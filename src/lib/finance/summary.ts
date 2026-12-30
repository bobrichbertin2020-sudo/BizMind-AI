// Money & Finance: loads a business's (or an idea's) money data and adds it up.
// Every query runs as the signed-in user, so row-level security decides what they see.

import type { createClient } from "@/lib/supabase/server";
import { financeTotals } from "@/lib/idea-sections";
import { EMPTY_INPUT, roundMoney, type ForecastInput } from "./calc";
import type { ExpenseCategory, FinancialForecast, IdeaFinancialLine } from "@/types/database";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export const PERIODS = ["month", "3m", "12m", "all"] as const;
export type Period = (typeof PERIODS)[number];
export const PERIOD_LABEL: Record<Period, string> = {
  month: "This month",
  "3m": "Last 3 months",
  "12m": "Last 12 months",
  all: "All time",
};
export const asPeriod = (v: unknown): Period => (PERIODS as readonly string[]).includes(String(v)) ? (v as Period) : "12m";

const ym = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
const monthStart = (d: Date, back: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1));
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** First day of the period (inclusive), or null for all time. */
export function periodStart(period: Period, now = new Date()): string | null {
  if (period === "all") return null;
  return isoDay(monthStart(now, period === "month" ? 0 : period === "3m" ? 2 : 11));
}

/** The calendar months from `from` (YYYY-MM) to this month, oldest first. */
function monthsBetween(from: string, now: Date): string[] {
  const out: string[] = [];
  const [y, m] = from.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1, 1));
  const end = ym(now);
  while (ym(d) <= end && out.length < 600) { out.push(ym(d)); d.setUTCMonth(d.getUTCMonth() + 1); }
  return out;
}

export type FinanceTx = {
  id: string; type: "INCOME" | "EXPENSE" | "TRANSFER"; amount: number; transaction_date: string;
  description: string | null; reference: string | null; category_id: string | null;
};
export type CategoryTotal = { id: string | null; name: string; amount: number; share: number; count: number };
export type MonthTotal = { month: string; income: number; expenses: number; profit: number };

export type FinanceSummary = {
  income: number; expenses: number; profit: number;
  /** Profit as a share of money in (%), or null with no money in. */
  margin: number | null;
  count: number;
  monthsInPeriod: number;
  averageIncome: number; averageExpenses: number; averageProfit: number;
  months: MonthTotal[];
  byCategory: { INCOME: CategoryTotal[]; EXPENSE: CategoryTotal[] };
};

export function summarize(tx: FinanceTx[], categories: Pick<ExpenseCategory, "id" | "name">[], period: Period, now = new Date()): FinanceSummary {
  const start = periodStart(period, now);
  const inPeriod = start ? tx.filter((t) => t.transaction_date >= start) : tx;
  const income = inPeriod.filter((t) => t.type === "INCOME").reduce((s, t) => s + t.amount, 0);
  const expenses = inPeriod.filter((t) => t.type === "EXPENSE").reduce((s, t) => s + t.amount, 0);

  const firstMonth = start
    ? start.slice(0, 7)
    : inPeriod.reduce((min, t) => (t.transaction_date.slice(0, 7) < min ? t.transaction_date.slice(0, 7) : min), ym(now));
  const monthKeys = monthsBetween(firstMonth, now);
  const byMonth = new Map(monthKeys.map((k) => [k, { income: 0, expenses: 0 }]));
  for (const t of inPeriod) {
    const row = byMonth.get(t.transaction_date.slice(0, 7));
    if (!row) continue;
    if (t.type === "INCOME") row.income += t.amount;
    else if (t.type === "EXPENSE") row.expenses += t.amount;
  }
  const months = monthKeys.map((month) => {
    const v = byMonth.get(month)!;
    return { month, income: roundMoney(v.income), expenses: roundMoney(v.expenses), profit: roundMoney(v.income - v.expenses) };
  });

  const names = new Map(categories.map((c) => [c.id, c.name]));
  const group = (type: "INCOME" | "EXPENSE", total: number): CategoryTotal[] => {
    const m = new Map<string | null, { amount: number; count: number }>();
    for (const t of inPeriod) {
      if (t.type !== type) continue;
      const key = t.category_id && names.has(t.category_id) ? t.category_id : null;
      const row = m.get(key) ?? { amount: 0, count: 0 };
      row.amount += t.amount; row.count += 1;
      m.set(key, row);
    }
    return [...m.entries()]
      .map(([id, v]) => ({ id, name: id ? names.get(id)! : "No type chosen", amount: roundMoney(v.amount), count: v.count, share: total > 0 ? Math.round((v.amount / total) * 1000) / 10 : 0 }))
      .sort((a, b) => b.amount - a.amount);
  };

  const n = Math.max(1, monthKeys.length);
  return {
    income: roundMoney(income), expenses: roundMoney(expenses), profit: roundMoney(income - expenses),
    margin: income > 0 ? Math.round(((income - expenses) / income) * 1000) / 10 : null,
    count: inPeriod.length,
    monthsInPeriod: monthKeys.length,
    averageIncome: roundMoney(income / n), averageExpenses: roundMoney(expenses / n), averageProfit: roundMoney((income - expenses) / n),
    months,
    byCategory: { INCOME: group("INCOME", income), EXPENSE: group("EXPENSE", expenses) },
  };
}

/** The current money figures of an idea (from its Money & Finance section). */
export async function loadIdeaPlan(supabase: ServerClient, ideaId: string) {
  const { data: section } = await supabase.from("idea_sections").select("current_version_id, status")
    .eq("idea_id", ideaId).eq("section_type", "finance").maybeSingle();
  if (!section?.current_version_id) return { status: section?.status ?? "pending", lines: [] as IdeaFinancialLine[], totals: null };
  const { data } = await supabase.from("idea_financial_lines").select("*")
    .eq("version_id", section.current_version_id).order("kind").order("sort_order");
  const lines = ((data ?? []) as IdeaFinancialLine[]).map((l) => ({ ...l, amount: Number(l.amount) }));
  return { status: section.status, lines, totals: lines.length ? financeTotals(lines) : null };
}
export type IdeaPlan = Awaited<ReturnType<typeof loadIdeaPlan>>;

/** Everything the Money & Finance page and its downloads need for a business. */
export async function loadBusinessFinance(supabase: ServerClient, businessId: string, period: Period, now = new Date()) {
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) return null;
  const { data: business } = await supabase.from("businesses").select("id, name, status, owner_id").eq("id", businessId).maybeSingle();
  if (!business) return null;

  // Enough rows for the period and for the 12-month chart
  const start = periodStart(period, now);
  const chartStart = periodStart("12m", now)!;
  const since = start && start < chartStart ? start : start ? chartStart : null;
  let q = supabase.from("transactions")
    .select("id, type, amount, transaction_date, description, reference, category_id")
    .eq("business_id", businessId).order("transaction_date", { ascending: false }).order("created_at", { ascending: false }).limit(100000);
  if (since) q = q.gte("transaction_date", since);

  const [{ data: txData }, { data: catData }, { data: allTime }, { data: forecastData }, { data: linkedIdea }] = await Promise.all([
    q,
    supabase.from("expense_categories").select("*").eq("business_id", businessId).order("applies_to").order("sort_order").order("name"),
    supabase.from("transactions").select("amount, type, category_id").eq("business_id", businessId).limit(100000),
    supabase.from("financial_forecasts").select("*").eq("business_id", businessId).order("updated_at", { ascending: false }),
    supabase.from("business_ideas").select("id, title").eq("business_id", businessId).limit(1).maybeSingle(),
  ]);

  const transactions = ((txData ?? []) as FinanceTx[]).map((t) => ({ ...t, amount: Number(t.amount) }));
  const categories = (catData ?? []) as ExpenseCategory[];
  const summary = summarize(transactions, categories, period, now);
  const chart = summarize(transactions, categories, "12m", now).months;
  const cashNow = ((allTime ?? []) as { amount: number; type: string }[])
    .reduce((s, t) => s + (t.type === "INCOME" ? Number(t.amount) : t.type === "EXPENSE" ? -Number(t.amount) : 0), 0);
  const uses: Record<string, number> = {};
  for (const t of (allTime ?? []) as { category_id: string | null }[]) if (t.category_id) uses[t.category_id] = (uses[t.category_id] ?? 0) + 1;
  const plan = linkedIdea ? { idea: linkedIdea as { id: string; title: string }, ...(await loadIdeaPlan(supabase, linkedIdea.id)) } : null;
  const start3 = periodStart("3m", now)!;
  const recent = summarize(transactions.filter((t) => t.transaction_date >= start3), categories, "3m", now);

  // Starting numbers for the forecast: the last 3 months' averages
  const suggested: ForecastInput = {
    ...EMPTY_INPUT,
    startingCash: Math.max(0, roundMoney(cashNow)),
    monthlySales: recent.averageIncome,
    monthlyFixedCosts: recent.averageExpenses,
  };

  return {
    business: business as { id: string; name: string; status: string; owner_id: string },
    transactions: start ? transactions.filter((t) => t.transaction_date >= start) : transactions,
    categories, uses, summary, chart, cashNow: roundMoney(cashNow), plan, suggested,
    forecasts: (forecastData ?? []) as FinancialForecast[],
  };
}
export type BusinessFinance = NonNullable<Awaited<ReturnType<typeof loadBusinessFinance>>>;

/** Everything the page and downloads need for an idea (planned figures, no real money yet). */
export async function loadIdeaFinance(supabase: ServerClient, ideaId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(ideaId)) return null;
  const { data: idea } = await supabase.from("business_ideas")
    .select("id, title, location, startup_cost_rwf, monthly_revenue_rwf, business_id").eq("id", ideaId).maybeSingle();
  if (!idea) return null;
  const [plan, { data: forecastData }] = await Promise.all([
    loadIdeaPlan(supabase, ideaId),
    supabase.from("financial_forecasts").select("*").eq("idea_id", ideaId).order("updated_at", { ascending: false }),
  ]);
  const budget = idea.startup_cost_rwf != null ? Number(idea.startup_cost_rwf) : null;
  const suggested: ForecastInput = {
    ...EMPTY_INPUT,
    startupCost: plan.totals?.startup ?? 0,
    startingCash: budget ?? plan.totals?.startup ?? 0,
    monthlySales: plan.totals?.monthlyRevenue ?? (idea.monthly_revenue_rwf != null ? Number(idea.monthly_revenue_rwf) : 0),
    monthlyFixedCosts: plan.totals?.monthlyCosts ?? 0,
  };
  return {
    idea: idea as { id: string; title: string; location: string | null; startup_cost_rwf: number | null; monthly_revenue_rwf: number | null; business_id: string | null },
    plan, suggested, budget,
    forecasts: (forecastData ?? []) as FinancialForecast[],
  };
}
export type IdeaFinance = NonNullable<Awaited<ReturnType<typeof loadIdeaFinance>>>;
