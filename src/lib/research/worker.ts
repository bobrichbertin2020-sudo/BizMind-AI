// Server-side only. Research worker: processes jobs queued in Admin → Research.
//   crawl            fetch the source's pages → documents (unapproved) + searchable chunks
//   reindex          re-embed a source's chunks with the current embedding model
//   extract_insights turn APPROVED documents into short market insights
// New documents are never used by the AI until an admin approves them
// (Admin → Research → Documents); chat only reads chunks of approved documents.

import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { ServiceClient } from "@/lib/supabase/service";
import { completeJson, embedTexts, toVector } from "@/lib/ai/llm";
import { fillTemplate, getAiConfigAsService, type AiConfig } from "@/lib/ai/config";
import { runAi } from "@/lib/ai/router";
import type { Json } from "@/types/database";

const MAX_PAGES_PER_JOB = 10;
const MAX_BYTES = 3 * 1024 * 1024;
const CHUNK_SIZE = 1200;
const CHUNK_OVERLAP = 150;

export type JobOutcome = { jobId: string; jobType: string; status: "COMPLETED" | "FAILED"; summary: Record<string, unknown> };

// ------------------------------------------------------------------
// Safe fetching (no private / internal addresses)
// ------------------------------------------------------------------
function isPrivateAddress(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::") return true;
    if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
    const mapped = v.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? isPrivateAddress(mapped[1]) : false;
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function assertPublicUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Only http(s) links can be crawled");
  if (url.username || url.password) throw new Error("Links with passwords can't be crawled");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(host)) throw new Error("Internal addresses can't be crawled");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
    throw new Error("Internal addresses can't be crawled");
  }
  return url;
}

async function safeFetch(raw: string): Promise<{ url: string; html: string }> {
  let current = raw;
  for (let hop = 0; hop < 4; hop++) {
    const url = await assertPublicUrl(current);
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
      headers: { "User-Agent": "BizMindResearchBot/1.0", Accept: "text/html,text/plain;q=0.9" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location")!, url).toString();
      continue;
    }
    if (!res.ok) throw new Error(`The page answered ${res.status}`);
    const type = res.headers.get("content-type") ?? "";
    if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) throw new Error(`Unsupported content (${type || "unknown"})`);
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) throw new Error("Page is too large");
    return { url: url.toString(), html: new TextDecoder().decode(buf) };
  }
  throw new Error("Too many redirects");
}

// ------------------------------------------------------------------
// Text handling
// ------------------------------------------------------------------
function decodeEntities(s: string) {
  return s
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

export function htmlToText(html: string): { title: string | null; text: string } {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const body = html
    .replace(/<(script|style|noscript|svg|head|nav|footer|form|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(sup|style)[^>]*class="[^"]*(reference|mw-editsection)[^"]*"[\s\S]*?<\/\1>/gi, " ") // citations, [edit] links
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|br)>|<br\s*\/?>/gi, "\n")
    // A tag ends at the first ">" that is not inside a quoted attribute value
    .replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, " ");
  const text = decodeEntities(body)
    .replace(/\[\s*(edit|\d+|citation needed)\s*\]/gi, " ")
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l && !/\{\{|\}\}|"wt":/.test(l)) // leftover template markup
    .join("\n");
  return { title: title ? decodeEntities(title).replace(/\s+/g, " ").trim().slice(0, 300) : null, text };
}

export function chunkText(text: string): string[] {
  const chunks: string[] = [];
  let buf = "";
  for (const para of text.split("\n")) {
    if (buf && buf.length + para.length + 1 > CHUNK_SIZE) {
      chunks.push(buf);
      buf = buf.slice(-CHUNK_OVERLAP);
    }
    buf += (buf ? "\n" : "") + para;
    while (buf.length > CHUNK_SIZE * 1.5) { // very long paragraph
      chunks.push(buf.slice(0, CHUNK_SIZE));
      buf = buf.slice(CHUNK_SIZE - CHUNK_OVERLAP);
    }
  }
  if (buf.trim().length > 50) chunks.push(buf);
  return chunks.slice(0, 200);
}

async function embedAndStore(service: ServiceClient, cfg: AiConfig, documentId: string, countryCode: string | null, chunks: string[]) {
  let stored = 0;
  for (let i = 0; i < chunks.length; i += 50) {
    const batch = chunks.slice(i, i + 50);
    const vectors = await embedTexts(cfg.provider, cfg.embeddingModel, batch, "document");
    const { error } = await service.from("knowledge_chunks").insert(batch.map((content, j) => ({
      document_id: documentId,
      chunk_index: i + j,
      content,
      embedding: toVector(vectors[j]),
      country_code: countryCode,
      metadata: { embedding_model: cfg.embeddingModel } as Json,
    })));
    if (error) throw new Error(error.message);
    stored += batch.length;
  }
  return stored;
}

// ------------------------------------------------------------------
// Job types
// ------------------------------------------------------------------
type Source = { id: string; name: string; url: string; country_code: string | null; status: string; crawl_config: Json };

async function crawl(service: ServiceClient, jobId: string, source: Source) {
  if (source.status !== "ACTIVE") throw new Error("Activate this source before crawling it");
  const cfg = await getAiConfigAsService(service, "advisor_system");
  const extra = (source.crawl_config as { urls?: unknown })?.urls;
  const urls = [source.url, ...(Array.isArray(extra) ? extra.map(String) : [])].slice(0, MAX_PAGES_PER_JOB);

  const summary = { pages: 0, new_documents: 0, unchanged: 0, chunks: 0, errors: [] as string[] };
  for (const u of urls) {
    try {
      const page = await safeFetch(u);
      summary.pages++;
      const { title, text } = htmlToText(page.html);
      if (text.length < 200) { summary.errors.push(`${u}: almost no text`); continue; }
      const hash = createHash("sha256").update(text).digest("hex");
      const { data: existing } = await service.from("research_documents").select("id").eq("content_hash", hash).maybeSingle();
      if (existing) { summary.unchanged++; continue; }

      const { data: doc, error } = await service.from("research_documents").insert({
        source_id: source.id, job_id: jobId, title: title ?? page.url, url: page.url, content_hash: hash,
        country_code: source.country_code ?? "RW", is_approved: false,
        metadata: { chars: text.length, embedding_model: cfg.embeddingModel, excerpt: text.slice(0, 500) } as Json,
      }).select("id").single();
      if (error || !doc) throw new Error(error?.message ?? "Couldn't save document");
      summary.new_documents++;
      summary.chunks += await embedAndStore(service, cfg, doc.id, source.country_code ?? "RW", chunkText(text));
    } catch (e) {
      summary.errors.push(`${u}: ${(e as Error).message}`.slice(0, 300));
    }
  }
  await service.from("research_sources").update({ last_crawled_at: new Date().toISOString() }).eq("id", source.id);
  if (!summary.pages) throw new Error(summary.errors[0] ?? "No page could be fetched");
  return summary;
}

async function reindex(service: ServiceClient, source: Source | null) {
  const cfg = await getAiConfigAsService(service, "advisor_system");
  let docsQuery = service.from("research_documents").select("id");
  if (source) docsQuery = docsQuery.eq("source_id", source.id);
  const { data: docs } = await docsQuery.limit(500);
  const ids = (docs ?? []).map((d) => d.id);
  let updated = 0;
  for (let i = 0; i < ids.length; i += 20) {
    const { data: chunks } = await service.from("knowledge_chunks").select("id, content").in("document_id", ids.slice(i, i + 20));
    const list = chunks ?? [];
    for (let j = 0; j < list.length; j += 50) {
      const batch = list.slice(j, j + 50);
      const vectors = await embedTexts(cfg.provider, cfg.embeddingModel, batch.map((c) => c.content), "document");
      for (let k = 0; k < batch.length; k++) {
        await service.from("knowledge_chunks").update({
          embedding: toVector(vectors[k]), metadata: { embedding_model: cfg.embeddingModel } as Json,
        }).eq("id", batch[k].id);
        updated++;
      }
    }
  }
  return { documents: ids.length, chunks_reembedded: updated, embedding_model: cfg.embeddingModel };
}

const FALLBACK_INSIGHTS_PROMPT = `Extract up to 3 short, factual market insights useful to small businesses in Rwanda from this document.
Return ONLY JSON: {"insights": [{"title": string, "content": string, "insight_type": "price"|"demand"|"regulation"|"trend"|"other", "confidence": number 0-1}]}
Use only facts stated in the document. Return {"insights": []} if there are none.

SOURCE: {{source}}
DOCUMENT:
{{document}}`;

async function extractInsights(service: ServiceClient, source: Source) {
  const cfg = await getAiConfigAsService(service, "research_insights");
  const { data: docs } = await service.from("research_documents").select("id, title")
    .eq("source_id", source.id).eq("is_approved", true).eq("is_quarantined", false)
    .order("created_at", { ascending: false }).limit(5);
  let created = 0;
  for (const d of docs ?? []) {
    const { data: chunks } = await service.from("knowledge_chunks").select("content")
      .eq("document_id", d.id).order("chunk_index").limit(6);
    const text = (chunks ?? []).map((c) => c.content).join("\n").slice(0, 7000);
    if (!text) continue;
    const { result: out } = await runAi({
      config: cfg, tier: "standard", task: "research_insights", usage: { client: service, userId: null },
      call: (spec) => completeJson<{ insights?: { title?: string; content?: string; insight_type?: string; confidence?: number }[] }>({
        provider: spec.provider, model: spec.modelId, reasoningEffort: spec.reasoningEffort, maxTokens: 1500,
        messages: [
          { role: "system", content: fillTemplate(cfg.promptContent ?? FALLBACK_INSIGHTS_PROMPT, { source: `${source.name} — ${d.title ?? ""}`, document: text }) },
          { role: "user", content: "Reply with the JSON object only." },
        ],
      }),
    });
    const rows = (out.insights ?? []).filter((x) => x.title && x.content).slice(0, 3).map((x) => ({
      country_code: source.country_code ?? "RW",
      insight_type: ["price", "demand", "regulation", "trend"].includes(String(x.insight_type)) ? String(x.insight_type) : "other",
      title: String(x.title).slice(0, 200),
      content: String(x.content).slice(0, 2000),
      source_ids: [source.id],
      confidence: Math.max(0, Math.min(1, Number(x.confidence) || 0.5)),
      valid_until: new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString(),
      data_points: { document_id: d.id } as Json,
    }));
    if (rows.length) {
      const { error } = await service.from("market_insights").insert(rows);
      if (error) throw new Error(error.message);
      created += rows.length;
    }
  }
  return { approved_documents: (docs ?? []).length, insights_created: created };
}

// ------------------------------------------------------------------
// Queue runner
// ------------------------------------------------------------------
export async function processResearchJobs(service: ServiceClient, limit = 3): Promise<JobOutcome[]> {
  const outcomes: JobOutcome[] = [];
  for (let n = 0; n < limit; n++) {
    const { data: next } = await service.from("research_jobs").select("id")
      .eq("status", "PENDING").order("created_at").limit(1).maybeSingle();
    if (!next) break;
    // Claim it (only if still PENDING, so two runners never take the same job)
    const { data: job } = await service.from("research_jobs")
      .update({ status: "RUNNING", started_at: new Date().toISOString() })
      .eq("id", next.id).eq("status", "PENDING").select("id, job_type, source_id").maybeSingle();
    if (!job) continue;

    try {
      const { data: source } = job.source_id
        ? await service.from("research_sources").select("id, name, url, country_code, status, crawl_config").eq("id", job.source_id).maybeSingle()
        : { data: null };
      let summary: Record<string, unknown>;
      if (job.job_type === "crawl") {
        if (!source) throw new Error("Source not found");
        summary = await crawl(service, job.id, source as Source);
      } else if (job.job_type === "reindex") {
        summary = await reindex(service, (source ?? null) as Source | null);
      } else if (job.job_type === "extract_insights") {
        if (!source) throw new Error("Source not found");
        summary = await extractInsights(service, source as Source);
      } else {
        throw new Error(`Unknown job type "${job.job_type}"`);
      }
      await service.from("research_jobs").update({
        status: "COMPLETED", completed_at: new Date().toISOString(), result_summary: summary as Json, error_message: null,
      }).eq("id", job.id);
      outcomes.push({ jobId: job.id, jobType: job.job_type, status: "COMPLETED", summary });
    } catch (e) {
      const message = (e as Error).message.slice(0, 500);
      await service.from("research_jobs").update({
        status: "FAILED", completed_at: new Date().toISOString(), error_message: message,
      }).eq("id", job.id);
      outcomes.push({ jobId: job.id, jobType: job.job_type, status: "FAILED", summary: { error: message } });
    }
  }
  return outcomes;
}
