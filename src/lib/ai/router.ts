// Server-side only. Decides which AI slot handles a task and keeps answers flowing when a provider
// fails: advanced (OpenAI) for big business analysis, standard (Gemini) for everyday tasks, and the
// other slot as an automatic backup. Every call can be logged to ai_usage_log.
import type { SupabaseClient } from "@supabase/supabase-js";
import { streamChat, type AiError, type AiProvider, type ChatMessage } from "@/lib/ai/llm";
import type { AiConfig, AiTier, ModelSpec } from "@/lib/ai/config";
import type { Database } from "@/types/database";

type Client = SupabaseClient<Database>;

export type AiTask =
  | "chat"
  | "idea_market" | "idea_plan" | "idea_finance" | "idea_report" | "idea_inventory"
  | "business_report" | "idea_extract" | "voice_cleanup" | "research_insights" | "translate"
  | "prompt_review" | "prompt_test_answer" | "answer_judge";

/** Fixed slot per task. Chat is decided per message (see classifyChatMessage). */
export const TASK_TIER: Record<Exclude<AiTask, "chat">, AiTier> = {
  idea_market: "advanced",
  idea_plan: "advanced",
  idea_finance: "advanced",
  idea_report: "advanced",
  business_report: "advanced",
  prompt_review: "advanced",
  idea_inventory: "standard",
  idea_extract: "standard",
  voice_cleanup: "standard",
  research_insights: "standard",
  translate: "standard",
  prompt_test_answer: "standard",
  answer_judge: "standard",
};

/** Plain-language list for the admin page. */
export const TASK_LABELS: Record<AiTask, string> = {
  chat: "Chat answers (decided per message)",
  idea_market: "Idea: market analysis",
  idea_plan: "Idea: business plan",
  idea_finance: "Idea: finance forecast",
  idea_report: "Idea: full report",
  idea_inventory: "Idea: inventory list",
  business_report: "Business: monthly report summary",
  idea_extract: "Saving an idea from a chat",
  voice_cleanup: "Cleaning up voice messages",
  research_insights: "Research insights",
  translate: "Translating answers (Translate buttons)",
  prompt_review: "Weekly prompt review (writing the new prompt)",
  prompt_test_answer: "Prompt tests (sample answers)",
  answer_judge: "Prompt tests (judging answers)",
};

// ------------------------------------------------------------------
// Chat: big analysis or simple question? Decided from the message itself (no extra AI call).
// ------------------------------------------------------------------
const ANALYSIS_WORDS = new RegExp(
  [
    // English
    "business ?plan", "forecast", "projection", "cash ?flow", "break[- ]?even", "profit and loss", "p&l", "\\broi\\b",
    "return on investment", "\\bloan", "\\binvest", "feasibility", "market (analysis|research|size|study)",
    "competitor", "competition", "strateg", "pricing", "financial (plan|model|analysis|statement)", "\\bbudget",
    "compare", "comparison", "\\bswot\\b", "expan(d|sion)", "\\bscal(e|ing) up", "valuation", "revenue model",
    "unit economics", "margin", "payback", "funding", "investor", "pitch",
    // French
    "plan d'affaires", "étude de marché", "rentabilit", "trésorerie", "prêt", "investiss", "concurren", "stratégi",
    // Kinyarwanda
    "igenamigambi", "inguzanyo", "ishoramari", "inyungu", "isoko", "igishoro",
  ].join("|"),
  "i",
);

/** Returns the slot a chat message needs, and why (shown in logs). */
export function classifyChatMessage(message: string, opts: { deep?: boolean } = {}): { tier: AiTier; reason: string } {
  if (opts.deep) return { tier: "advanced", reason: "deep analysis switched on" };
  const text = message.trim();
  if (ANALYSIS_WORDS.test(text)) return { tier: "advanced", reason: "asks for business analysis" };
  // Several real figures (amounts, quantities, prices) usually mean calculations
  const figures = text.match(/\d[\d,. ]{2,}\d/g)?.length ?? 0;
  if (figures >= 2) return { tier: "advanced", reason: "contains several figures" };
  if (text.length > 600) return { tier: "advanced", reason: "long, detailed question" };
  return { tier: "standard", reason: "simple question" };
}

// ------------------------------------------------------------------
// Which models to try, in order: the chosen slot first, then the other one as backup.
// A provider that is out of credits or has no key is skipped for a while, so users don't wait on it.
// ------------------------------------------------------------------
const SKIP_MS = 10 * 60 * 1000;
const downUntil = new Map<AiProvider, number>();

function isHardFailure(e: unknown) {
  const err = e as AiError;
  return (
    err?.code === "missing_api_key" ||
    err?.code === "insufficient_quota" ||
    err?.status === 401 ||
    err?.status === 403 ||
    /no credits|insufficient_quota|billing|credit balance/i.test(err?.message ?? "")
  );
}

/** Provider currently skipped because it's out of credits or misconfigured (for the admin page). */
export function unavailableProviders(): AiProvider[] {
  const now = Date.now();
  return [...downUntil].filter(([, until]) => until > now).map(([p]) => p);
}

export function candidates(config: AiConfig, tier: AiTier): ModelSpec[] {
  const first = tier === "advanced" && config.advanced ? config.advanced : config.standard;
  const second = first === config.standard ? config.advanced : config.standard;
  const list = second && !(second.provider === first.provider && second.modelId === first.modelId) ? [first, second] : [first];
  const now = Date.now();
  const healthy = list.filter((s) => (downUntil.get(s.provider) ?? 0) <= now);
  // Always try at least one, even if every provider looked down a moment ago
  return healthy.length ? healthy : [list[list.length - 1]];
}

function noteFailure(spec: ModelSpec, e: unknown) {
  if (isHardFailure(e)) {
    downUntil.set(spec.provider, Date.now() + SKIP_MS);
    console.warn(`[ai] ${spec.provider} unavailable (${(e as Error)?.message?.slice(0, 120)}); skipping it for 10 minutes`);
  } else {
    console.warn(`[ai] ${spec.provider}/${spec.modelId} failed: ${(e as Error)?.message?.slice(0, 160)}`);
  }
}

export type AiRun<T> = { result: T; used: ModelSpec; fellBack: boolean; latencyMs: number };

/**
 * Runs a one-shot AI call on the chosen slot, switching to the backup slot if it fails.
 * `call` gets the model to use. Logs to ai_usage_log when `usage` is given.
 */
export async function runAi<T>(opts: {
  config: AiConfig;
  tier: AiTier;
  task: AiTask;
  call: (spec: ModelSpec) => Promise<T>;
  usage?: UsageContext;
}): Promise<AiRun<T>> {
  const started = Date.now();
  const list = candidates(opts.config, opts.tier);
  let lastError: unknown;
  for (let i = 0; i < list.length; i++) {
    try {
      const result = await opts.call(list[i]);
      const run = { result, used: list[i], fellBack: i > 0 || list[i].tier !== opts.tier, latencyMs: Date.now() - started };
      if (opts.usage) await logAiUsage(opts.usage, { task: opts.task, requestedTier: opts.tier, run });
      return run;
    } catch (e) {
      lastError = e;
      noteFailure(list[i], e);
    }
  }
  if (opts.usage) {
    await logAiUsage(opts.usage, { task: opts.task, requestedTier: opts.tier, error: lastError, latencyMs: Date.now() - started });
  }
  throw lastError;
}

/**
 * Streams a chat reply on the chosen slot. Switches to the backup only if the first model fails
 * before sending any text (a half-written answer is never mixed with another model's).
 * `onModel` is called once with the model that is answering.
 */
export async function* streamAi(opts: {
  config: AiConfig;
  tier: AiTier;
  messages: ChatMessage[];
  onModel: (spec: ModelSpec, fellBack: boolean) => void;
  signal?: AbortSignal;
}): AsyncGenerator<string> {
  const list = candidates(opts.config, opts.tier);
  let lastError: unknown;
  for (let i = 0; i < list.length; i++) {
    const spec = list[i];
    let sent = false;
    try {
      const it = streamChat({
        provider: spec.provider,
        model: spec.modelId,
        messages: opts.messages,
        temperature: spec.temperature,
        maxTokens: spec.maxTokens,
        reasoningEffort: spec.reasoningEffort,
        signal: opts.signal,
      });
      let next = await it.next();
      opts.onModel(spec, i > 0 || spec.tier !== opts.tier);
      while (!next.done) {
        sent = true;
        yield next.value;
        next = await it.next();
      }
      return;
    } catch (e) {
      if (sent) throw e;
      lastError = e;
      noteFailure(spec, e);
    }
  }
  throw lastError;
}

// ------------------------------------------------------------------
// Usage log + daily limit on advanced answers
// ------------------------------------------------------------------
export type UsageContext = { client: Client; userId: string | null; limited?: boolean };

/** Advanced answers each user gets per day (Rwanda time). AI_ADVANCED_DAILY_LIMIT, default 20; 0 = none. */
export function advancedDailyLimit(): number {
  const raw = process.env.AI_ADVANCED_DAILY_LIMIT?.trim();
  const n = raw ? Number(raw) : 20;
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 20;
}

/** Start of today in Kigali (UTC+2, no daylight saving), as an ISO time. */
export function kigaliDayStart(now = new Date()): string {
  const k = new Date(now.getTime() + 2 * 3600_000);
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - 2 * 3600_000).toISOString();
}

/**
 * The slot a user actually gets: advanced only if one is active and they're under today's limit.
 * `limited` = they wanted advanced but hit the limit.
 */
export async function tierForUser(
  client: Client,
  userId: string,
  config: AiConfig,
  wanted: AiTier,
): Promise<{ tier: AiTier; limited: boolean; usedToday: number; limit: number }> {
  const limit = advancedDailyLimit();
  if (wanted !== "advanced" || !config.advanced) return { tier: "standard", limited: false, usedToday: 0, limit };
  const { count } = await client.from("ai_usage_log").select("id", { count: "exact", head: true })
    .eq("user_id", userId).eq("used_tier", "advanced").gte("created_at", kigaliDayStart());
  const usedToday = count ?? 0;
  return usedToday >= limit
    ? { tier: "standard", limited: true, usedToday, limit }
    : { tier: "advanced", limited: false, usedToday, limit };
}

export async function logAiUsage(
  usage: UsageContext,
  entry: { task: AiTask; requestedTier: AiTier; run?: Omit<AiRun<unknown>, "result">; error?: unknown; latencyMs?: number },
) {
  const { run } = entry;
  const { error } = await usage.client.from("ai_usage_log").insert({
    user_id: usage.userId,
    task: entry.task,
    requested_tier: usage.limited ? "advanced" : entry.requestedTier,
    used_tier: run?.used.tier ?? null,
    provider: run?.used.provider ?? null,
    model_id: run?.used.modelId ?? null,
    model_version_id: run?.used.modelVersionId ?? null,
    fell_back: run?.fellBack ?? false,
    limited: usage.limited ?? false,
    error: entry.error ? String((entry.error as Error)?.message ?? entry.error).slice(0, 300) : null,
    latency_ms: run?.latencyMs ?? entry.latencyMs ?? null,
  });
  if (error) console.error("[ai usage]", error.message); // never block an answer on logging
}
