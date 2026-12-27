// Shared (client + server) definitions for an idea's workspace sections.
// Each saved idea owns one section of each type; every change is a new version.

import { z } from "zod";
import type { IdeaSectionType } from "@/types/database";

export const SECTION_ORDER: IdeaSectionType[] = ["market", "plan", "finance", "inventory", "report"];

export const SECTION_META: Record<IdeaSectionType, { label: string; short: string; description: string }> = {
  market: { label: "Market research", short: "Market", description: "Customers, demand, competition and prices" },
  plan: { label: "Business plan", short: "Plan", description: "How the business will work, step by step" },
  finance: { label: "Money & Finance", short: "Money", description: "Startup costs, monthly costs, revenue and profit" },
  inventory: { label: "Inventory", short: "Inventory", description: "Starter stock, equipment and supplies" },
  report: { label: "Feasibility report", short: "Report", description: "BizMind's verdict on the whole idea" },
};

/** Prompt type in ai_prompt_versions for each section. */
export const SECTION_PROMPT: Record<IdeaSectionType, string> = {
  market: "idea_market",
  plan: "idea_plan",
  finance: "idea_finance",
  inventory: "idea_inventory",
  report: "idea_report",
};

// ------------------------------------------------------------------
// Lenient parsers: AI output is cleaned, never trusted as-is
// ------------------------------------------------------------------
const text = (max = 4000) =>
  z.preprocess((v) => (v == null ? "" : typeof v === "string" ? v : String(v)), z.string()).transform((s) => s.trim().slice(0, max));

const textList = (maxItems = 15, max = 500) =>
  z.preprocess(
    (v) => (Array.isArray(v) ? v : typeof v === "string" && v ? [v] : []),
    z.array(z.unknown())
  ).transform((a) =>
    a.map((x) => (typeof x === "string" ? x : x && typeof x === "object" ? Object.values(x).join(" — ") : String(x ?? "")))
      .map((s) => s.trim().slice(0, max)).filter(Boolean).slice(0, maxItems)
  );

/** "50,000 RWF" / "50000" / 50000 → 50000. Bad values become 0. */
export const amount = z.preprocess((v) => {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[^\d.]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}, z.number()).transform((n) => (Number.isFinite(n) && n > 0 ? Math.min(Math.round(n * 100) / 100, 1e13) : 0));

const objList = <T extends z.ZodRawShape>(shape: T, maxItems = 30) =>
  z.preprocess((v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []), z.array(z.object(shape)))
    .transform((a) => a.slice(0, maxItems));

const moneyLines = objList({ label: text(200), amount, note: text(500).optional() });

export const SECTION_SCHEMA = {
  market: z.object({
    summary: text(),
    customer_segments: objList({ name: text(200), description: text(1000) }, 10),
    demand: text(),
    competition: objList({ name: text(200), notes: text(1000) }, 10),
    pricing: text(),
    location_notes: text(),
    opportunities: textList(),
    threats: textList(),
  }),
  plan: z.object({
    executive_summary: text(),
    problem: text(),
    solution: text(),
    value_proposition: text(),
    marketing: textList(),
    operations: textList(),
    team: text(),
    legal_steps: textList(),
    milestones: objList({ when: text(100), what: text(500) }, 15),
  }),
  finance: z.object({
    startup_costs: moneyLines,
    monthly_costs: moneyLines,
    revenue_streams: moneyLines,
    assumptions: textList(),
    notes: text(),
  }),
  inventory: z.object({
    items: objList({
      name: text(200),
      category: text(100),
      quantity: amount,
      unit: text(40),
      unit_cost: amount,
      supplier_hint: text(200),
    }, 40),
    notes: text(),
  }),
  report: z.object({
    verdict: z.preprocess((v) => (typeof v === "string" ? v.toLowerCase() : v), z.enum(["go", "caution", "rethink"]).catch("caution")),
    score: z.preprocess((v) => Number(v), z.number().catch(5)).transform((n) => Math.max(1, Math.min(10, Math.round(n)))),
    summary: text(),
    strengths: textList(),
    weaknesses: textList(),
    key_numbers: textList(),
    recommendations: textList(),
  }),
} as const;

export type MarketContent = z.output<typeof SECTION_SCHEMA.market>;
export type PlanContent = z.output<typeof SECTION_SCHEMA.plan>;
export type FinanceContent = z.output<typeof SECTION_SCHEMA.finance>;
export type InventoryContent = z.output<typeof SECTION_SCHEMA.inventory>;
export type ReportContent = z.output<typeof SECTION_SCHEMA.report>;

/** Text-only fields stored in the version's JSON (numbers live in typed tables). */
export function parseStoredContent<T extends IdeaSectionType>(type: T, content: unknown): z.output<(typeof SECTION_SCHEMA)[T]> {
  const r = SECTION_SCHEMA[type].safeParse(content ?? {});
  return (r.success ? r.data : SECTION_SCHEMA[type].parse({})) as z.output<(typeof SECTION_SCHEMA)[T]>;
}

/** Finance totals from its lines. */
export function financeTotals(lines: { kind: string; amount: number | string }[]) {
  const sum = (k: string) => lines.filter((l) => l.kind === k).reduce((s, l) => s + Number(l.amount), 0);
  const startup = sum("startup");
  const monthlyCosts = sum("monthly_cost");
  const monthlyRevenue = sum("revenue");
  const monthlyProfit = monthlyRevenue - monthlyCosts;
  const breakEvenMonths = monthlyProfit > 0 ? Math.ceil(startup / monthlyProfit) : null;
  return { startup, monthlyCosts, monthlyRevenue, monthlyProfit, breakEvenMonths };
}
