// Server-side only: load and generate an idea's workspace sections.
// Every query runs as the signed-in user, so RLS keeps each user (and each idea) separate.

import type { createClient } from "@/lib/supabase/server";
import { completeJson } from "@/lib/ai/llm";
import { fillTemplate, getAiConfig } from "@/lib/ai/config";
import { runAi, TASK_TIER, tierForUser, type AiTask } from "@/lib/ai/router";
import {
  SECTION_ORDER, SECTION_PROMPT, SECTION_SCHEMA, SECTION_META, financeTotals, parseStoredContent,
} from "@/lib/idea-sections";
import type {
  BusinessIdea, IdeaFinancialLine, IdeaInventoryLine, IdeaSection, IdeaSectionType, IdeaSectionVersion, Json,
} from "@/types/database";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export interface LoadedSection {
  section: IdeaSection;
  version: IdeaSectionVersion | null;
  financeLines: IdeaFinancialLine[];
  inventoryLines: IdeaInventoryLine[];
}

const rwf = (n: number) => `${Math.round(n).toLocaleString("en-US")} RWF`;

/** Loads one version's money / stock lines. */
export async function loadVersionLines(supabase: ServerClient, version: IdeaSectionVersion | null) {
  if (!version) return { financeLines: [] as IdeaFinancialLine[], inventoryLines: [] as IdeaInventoryLine[] };
  const [fin, inv] = await Promise.all([
    version.section_type === "finance"
      ? supabase.from("idea_financial_lines").select("*").eq("version_id", version.id).order("kind").order("sort_order")
      : Promise.resolve({ data: [] }),
    version.section_type === "inventory"
      ? supabase.from("idea_inventory_lines").select("*").eq("version_id", version.id).order("sort_order")
      : Promise.resolve({ data: [] }),
  ]);
  return {
    financeLines: ((fin.data ?? []) as IdeaFinancialLine[]).map((l) => ({ ...l, amount: Number(l.amount) })),
    inventoryLines: ((inv.data ?? []) as IdeaInventoryLine[]).map((l) => ({
      ...l, quantity: Number(l.quantity), unit_cost: Number(l.unit_cost),
    })),
  };
}

/** All five sections of one idea with their current versions. */
export async function loadIdeaSections(supabase: ServerClient, ideaId: string): Promise<Record<IdeaSectionType, LoadedSection | null>> {
  const { data: sections } = await supabase.from("idea_sections").select("*").eq("idea_id", ideaId);
  const list = (sections ?? []) as IdeaSection[];
  const versionIds = list.map((s) => s.current_version_id).filter((x): x is string => !!x);
  const { data: versions } = versionIds.length
    ? await supabase.from("idea_section_versions").select("*").in("id", versionIds)
    : { data: [] };
  const vById = new Map(((versions ?? []) as IdeaSectionVersion[]).map((v) => [v.id, v]));

  const out = {} as Record<IdeaSectionType, LoadedSection | null>;
  await Promise.all(SECTION_ORDER.map(async (type) => {
    const section = list.find((s) => s.section_type === type);
    if (!section) { out[type] = null; return; }
    const version = section.current_version_id ? vById.get(section.current_version_id) ?? null : null;
    out[type] = { section, version, ...(await loadVersionLines(supabase, version)) };
  }));
  return out;
}

/** The idea's own fields as plain text for prompts. */
export function ideaAsText(idea: BusinessIdea): string {
  const steps = Array.isArray(idea.next_steps) ? (idea.next_steps as string[]) : [];
  const risks = Array.isArray(idea.risks) ? (idea.risks as string[]) : [];
  return [
    `Title: ${idea.title}`,
    idea.summary && `Summary: ${idea.summary}`,
    idea.industry_name && `Industry: ${idea.industry_name}`,
    `Location: ${idea.location || "Rwanda"}`,
    idea.startup_cost_rwf != null && `User's budget / estimated startup cost: ${rwf(Number(idea.startup_cost_rwf))}`,
    idea.monthly_revenue_rwf != null && `Expected monthly revenue: ${rwf(Number(idea.monthly_revenue_rwf))}`,
    idea.target_customers && `Target customers: ${idea.target_customers}`,
    idea.revenue_model && `Revenue model: ${idea.revenue_model}`,
    steps.length > 0 && `Next steps: ${steps.join("; ")}`,
    risks.length > 0 && `Risks: ${risks.join("; ")}`,
  ].filter(Boolean).join("\n");
}

/** A compact text summary of a section's current version (for the report and for chat context). */
export function sectionAsText(type: IdeaSectionType, s: LoadedSection | null, maxChars = 1500): string | null {
  if (!s?.version) return null;
  const c = parseStoredContent(type, s.version.content) as Record<string, unknown>;
  let body: string;
  if (type === "finance") {
    const t = financeTotals(s.financeLines);
    body = [
      `Startup cost ${rwf(t.startup)}; monthly costs ${rwf(t.monthlyCosts)}; monthly revenue ${rwf(t.monthlyRevenue)}; monthly profit ${rwf(t.monthlyProfit)}`
        + (t.breakEvenMonths ? `; break-even in about ${t.breakEvenMonths} months` : "; no break-even at these numbers"),
      ...s.financeLines.map((l) => `- ${l.kind}: ${l.label} ${rwf(l.amount)}`),
    ].join("\n");
  } else if (type === "inventory") {
    const total = s.inventoryLines.reduce((sum, l) => sum + l.quantity * l.unit_cost, 0);
    body = [`Starter inventory total ${rwf(total)}`,
      ...s.inventoryLines.map((l) => `- ${l.name}: ${l.quantity} ${l.unit ?? ""} × ${rwf(l.unit_cost)}`)].join("\n");
  } else {
    body = Object.entries(c)
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : Object.values(x as object).join(" — "))).join("; ") : v}`)
      .filter((line) => !line.endsWith(": "))
      .join("\n");
  }
  return `${SECTION_META[type].label.toUpperCase()} (version ${s.version.version_no}):\n${body}`.slice(0, maxChars);
}

const FALLBACK_SECTION_PROMPT = `You are BizMind, a business advisor for Rwanda. Return ONLY a JSON object for the "{{section}}" section of this business idea.

IDEA:
{{idea}}
{{extra}}`;

/**
 * Generates one section with the AI and saves it as a new version.
 * Returns the new version number, or throws with a user-safe message on failure.
 */
export async function generateSection(
  supabase: ServerClient,
  idea: BusinessIdea,
  sectionId: string,
  type: IdeaSectionType,
  instruction?: string | null,
): Promise<{ id: string; version_no: number }> {
  await supabase.rpc("set_idea_section_status", { p_section_id: sectionId, p_status: "generating" });

  try {
    const config = await getAiConfig(supabase, SECTION_PROMPT[type]);

    // The report reads the other sections of THIS idea only
    let ideaText = ideaAsText(idea);
    if (type === "report") {
      const all = await loadIdeaSections(supabase, idea.id);
      const others = SECTION_ORDER.filter((t) => t !== "report").map((t) => sectionAsText(t, all[t], 2500)).filter(Boolean);
      ideaText += others.length ? `\n\n${others.join("\n\n")}` : "\n\n(No other sections yet.)";
    }

    const extra = instruction?.trim()
      ? `\nTHE USER ASKED FOR THESE CHANGES (follow them):\n${instruction.trim().slice(0, 500)}`
      : "";
    const prompt = fillTemplate(config.promptContent ?? FALLBACK_SECTION_PROMPT, {
      idea: ideaText, extra, section: SECTION_META[type].label,
    });

    // Market, plan, finance and report → advanced slot (within the user's daily limit); inventory → standard
    const task = `idea_${type}` as AiTask;
    const choice = await tierForUser(supabase, idea.user_id, config, TASK_TIER[task as Exclude<AiTask, "chat">]);
    const { result: raw, used } = await runAi({
      config,
      tier: choice.tier,
      task,
      usage: { client: supabase, userId: idea.user_id, limited: choice.limited },
      call: (spec) => completeJson<unknown>({
        provider: spec.provider,
        model: spec.modelId,
        messages: [
          { role: "system", content: prompt },
          { role: "user", content: `Write the ${SECTION_META[type].label} now. Reply with the JSON object only.` },
        ],
        temperature: spec.temperature,
        maxTokens: Math.max(spec.maxTokens ?? 0, 3000),
        reasoningEffort: spec.reasoningEffort,
      }),
    });
    const content = SECTION_SCHEMA[type].parse(raw ?? {});

    const { data, error } = await supabase.rpc("save_idea_section_version", {
      p_section_id: sectionId,
      p_content: content as unknown as Json,
      p_source: "ai",
      p_instruction: instruction?.trim() || null,
      p_model_version_id: used.modelVersionId,
      p_prompt_version_id: config.promptVersionId,
    });
    if (error) throw new Error(error.message);
    return data as { id: string; version_no: number };
  } catch (e) {
    const message = e instanceof Error ? e.message : "AI request failed";
    await supabase.rpc("set_idea_section_status", { p_section_id: sectionId, p_status: "failed", p_error: message });
    throw e;
  }
}
