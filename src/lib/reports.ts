// Reports: the monthly report of one business. Every number is worked out here,
// from the owner's own records; the AI only writes words about these numbers.
// Queries run as the signed-in user, so row-level security decides access.

import { z } from "zod";
import type { createClient } from "@/lib/supabase/server";
import { itemStatus } from "@/lib/inventory";
import type { BusinessReport } from "@/types/database";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const round2 = (n: number) => Math.round(n * 100) / 100;
const rwf = (n: number) => `${Math.round(n).toLocaleString("en-US")} RWF`;

/** "2026-11" → "November 2026" */
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
/** This month in Kigali (UTC+2), as YYYY-MM. */
export function kigaliMonth(now = new Date()): string {
  const k = new Date(now.getTime() + 2 * 3600_000);
  return `${k.getUTCFullYear()}-${String(k.getUTCMonth() + 1).padStart(2, "0")}`;
}
export function addMonths(ym: string, n: number): string {
  const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
/** The 12 months the picker offers, newest first. */
export const recentMonths = (now = new Date()) => Array.from({ length: 12 }, (_, i) => addMonths(kigaliMonth(now), -i));
/** A valid month from the address, or the current month. Never in the future, at most 5 years back. */
export function asMonth(v: unknown, now = new Date()): string {
  const cur = kigaliMonth(now);
  const s = typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : cur;
  return s > cur || s < addMonths(cur, -60) ? cur : s;
}

export type MonthMoney = { month: string; income: number; expenses: number; profit: number; count: number };
export type TypeTotal = { name: string; amount: number; share: number };
export type Watch = { level: "bad" | "warn" | "info"; text: string };

export interface MonthlyReport {
  business: { id: string; name: string };
  month: string;
  isCurrentMonth: boolean;
  money: MonthMoney & { margin: number | null; daysWithRecords: number };
  previous: MonthMoney;
  change: { income: number | null; expenses: number | null; profit: number };
  trend: MonthMoney[];
  costTypes: TypeTotal[];
  incomeTypes: TypeTotal[];
  biggest: { date: string; type: "INCOME" | "EXPENSE"; amount: number; description: string | null }[];
  stock: {
    tracked: boolean; items: number; value: number; low: { name: string; left: string }[]; out: { name: string }[];
    moves: { in: number; out: number; count: number };
    topOut: { name: string; quantity: string; value: number }[];
  };
  team: { active: number; salaries: number };
  watch: Watch[];
  summaries: (BusinessReport & { parsed: ReportSummary | null })[];
}

export const reportSummarySchema = z.object({
  summary: z.string().trim().min(1).max(1500),
  wins: z.array(z.string().trim().min(1).max(300)).max(4).catch([]),
  watch: z.array(z.string().trim().min(1).max(300)).max(4).catch([]),
  next_steps: z.array(z.string().trim().min(1).max(300)).max(4).catch([]),
});
export type ReportSummary = z.infer<typeof reportSummarySchema>;

const pct = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : null);

export async function loadMonthlyReport(supabase: ServerClient, businessId: string, month: string, now = new Date()): Promise<MonthlyReport | null> {
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) return null;
  const { data: business } = await supabase.from("businesses").select("id, name").eq("id", businessId).maybeSingle();
  if (!business) return null;

  const from = `${addMonths(month, -5)}-01`;
  const end = `${addMonths(month, 1)}-01`;
  const monthStart = `${month}-01`;
  const [{ data: tx }, { data: cats }, { data: items }, { data: moves }, { data: staff }, { data: saved }] = await Promise.all([
    supabase.from("transactions").select("type, amount, transaction_date, category_id, description")
      .eq("business_id", businessId).gte("transaction_date", from).lt("transaction_date", end).limit(100000),
    supabase.from("expense_categories").select("id, name").eq("business_id", businessId),
    supabase.from("inventory_items").select("id, name, unit, unit_cost, selling_price, quantity_in_stock, reorder_point, is_active").eq("business_id", businessId),
    supabase.from("stock_movements").select("item_id, kind, change, unit_cost")
      .eq("business_id", businessId).gte("movement_date", monthStart).lt("movement_date", end).limit(100000),
    supabase.from("employees").select("salary, is_active").eq("business_id", businessId),
    supabase.from("business_reports").select("*").eq("business_id", businessId).eq("month", monthStart)
      .order("created_at", { ascending: false }).limit(20),
  ]);

  const rows = (tx ?? []).map((t) => ({ ...t, amount: Number(t.amount) }));
  const sumMonth = (m: string): MonthMoney => {
    const r = rows.filter((t) => t.transaction_date.startsWith(m));
    const income = round2(r.filter((t) => t.type === "INCOME").reduce((s, t) => s + t.amount, 0));
    const expenses = round2(r.filter((t) => t.type === "EXPENSE").reduce((s, t) => s + t.amount, 0));
    return { month: m, income, expenses, profit: round2(income - expenses), count: r.length };
  };
  const trend = Array.from({ length: 6 }, (_, i) => sumMonth(addMonths(month, i - 5)));
  const cur = trend[5];
  const prev = trend[4];
  const inMonth = rows.filter((t) => t.transaction_date.startsWith(month));

  const catName = new Map((cats ?? []).map((c) => [c.id, c.name]));
  const byType = (type: "INCOME" | "EXPENSE", total: number): TypeTotal[] => {
    const m = new Map<string, number>();
    for (const t of inMonth) {
      if (t.type !== type) continue;
      const name = (t.category_id && catName.get(t.category_id)) || "No type chosen";
      m.set(name, (m.get(name) ?? 0) + t.amount);
    }
    return [...m.entries()].map(([name, amount]) => ({ name, amount: round2(amount), share: total > 0 ? Math.round((amount / total) * 1000) / 10 : 0 }))
      .sort((a, b) => b.amount - a.amount);
  };
  const costTypes = byType("EXPENSE", cur.expenses);
  const incomeTypes = byType("INCOME", cur.income);

  // Stock
  const inv = (items ?? []).map((i) => ({ ...i, unit_cost: Number(i.unit_cost), selling_price: Number(i.selling_price), quantity_in_stock: Number(i.quantity_in_stock), reorder_point: Number(i.reorder_point) }));
  const active = inv.filter((i) => i.is_active);
  const byId = new Map(inv.map((i) => [i.id, i]));
  const outByItem = new Map<string, number>();
  const mv = { in: 0, out: 0, count: 0 };
  for (const m of moves ?? []) {
    if (m.kind === "in" || m.kind === "start") mv.in += 1;
    else if (m.kind === "out") { mv.out += 1; outByItem.set(m.item_id, (outByItem.get(m.item_id) ?? 0) - Number(m.change)); }
    else mv.count += 1;
  }
  const fmtQ = (n: number, unit: string) => `${n.toLocaleString("en-US", { maximumFractionDigits: 3 })} ${unit}`;
  const low = active.filter((i) => itemStatus(i) === "low").map((i) => ({ name: i.name, left: fmtQ(i.quantity_in_stock, i.unit) }));
  const out = active.filter((i) => itemStatus(i) === "out").map((i) => ({ name: i.name }));
  const topOut = [...outByItem.entries()].map(([id, q]) => {
    const it = byId.get(id);
    return { name: it?.name ?? "Deleted item", quantity: fmtQ(q, it?.unit ?? ""), value: round2(q * (it?.selling_price ?? 0)), q };
  }).sort((a, b) => b.q - a.q).slice(0, 5).map((r) => ({ name: r.name, quantity: r.quantity, value: r.value }));

  const team = {
    active: (staff ?? []).filter((e) => e.is_active).length,
    salaries: round2((staff ?? []).filter((e) => e.is_active).reduce((s, e) => s + Number(e.salary ?? 0), 0)),
  };

  // Things to watch: fixed rules, so they are always the same for the same numbers
  const watch: Watch[] = [];
  const isCurrentMonth = month === kigaliMonth(now);
  if (cur.count === 0) watch.push({ level: "info", text: isCurrentMonth ? "No money records yet this month. Add your sales and costs to see your profit." : "No money records for this month." });
  else {
    if (cur.profit < 0) watch.push({ level: "bad", text: `This month was a loss of ${rwf(-cur.profit)}: more money went out than came in.` });
    const ei = pct(cur.expenses, prev.expenses), ii = pct(cur.income, prev.income);
    if (ei !== null && ei >= 20 && !isCurrentMonth) watch.push({ level: "warn", text: `Money out went up ${ei}% compared to ${monthLabel(prev.month)}.` });
    if (ii !== null && ii <= -20 && !isCurrentMonth) watch.push({ level: "warn", text: `Money in went down ${-ii}% compared to ${monthLabel(prev.month)}.` });
    const untyped = costTypes.find((c) => c.name === "No type chosen");
    if (untyped && untyped.share >= 30) watch.push({ level: "info", text: `${untyped.share}% of money out has no type. Choose a type (Rent, Stock…) to see where money goes.` });
  }
  if (out.length) watch.push({ level: "bad", text: `${out.length} item${out.length === 1 ? " is" : "s are"} out of stock: ${out.slice(0, 4).map((i) => i.name).join(", ")}${out.length > 4 ? "…" : ""}.` });
  if (low.length) watch.push({ level: "warn", text: `${low.length} item${low.length === 1 ? " is" : "s are"} low on stock: ${low.slice(0, 4).map((i) => i.name).join(", ")}${low.length > 4 ? "…" : ""}.` });

  const days = new Set(inMonth.map((t) => t.transaction_date)).size;
  return {
    business, month, isCurrentMonth,
    money: { ...cur, margin: cur.income > 0 ? Math.round((cur.profit / cur.income) * 1000) / 10 : null, daysWithRecords: days },
    previous: prev,
    change: { income: pct(cur.income, prev.income), expenses: pct(cur.expenses, prev.expenses), profit: round2(cur.profit - prev.profit) },
    trend, costTypes, incomeTypes,
    biggest: [...inMonth].filter((t) => t.type !== "TRANSFER").sort((a, b) => b.amount - a.amount).slice(0, 5)
      .map((t) => ({ date: t.transaction_date, type: t.type as "INCOME" | "EXPENSE", amount: t.amount, description: t.description })),
    stock: {
      tracked: inv.length > 0, items: active.length,
      value: Math.round(active.reduce((s, i) => s + i.quantity_in_stock * i.unit_cost, 0)),
      low, out, moves: mv, topOut,
    },
    team, watch,
    summaries: ((saved ?? []) as BusinessReport[]).map((r) => {
      const p = reportSummarySchema.safeParse(r.content);
      return { ...r, parsed: p.success ? p.data : null };
    }),
  };
}

/** The checked numbers, as plain text for the AI (it may use only these). */
export function reportFacts(r: MonthlyReport): string {
  const L: string[] = [];
  const m = r.money;
  L.push(`Business: ${r.business.name}`);
  L.push(`Month: ${monthLabel(r.month)}${r.isCurrentMonth ? " (the month is not finished yet)" : ""}`);
  L.push(`Money records this month: ${m.count}, on ${m.daysWithRecords} different days`);
  L.push(`Money in: ${rwf(m.income)}`);
  L.push(`Money out: ${rwf(m.expenses)}`);
  L.push(`${m.profit >= 0 ? "Profit" : "Loss"}: ${rwf(Math.abs(m.profit))}${m.margin !== null ? ` (profit margin ${m.margin}%)` : ""}`);
  L.push(`Previous month (${monthLabel(r.previous.month)}): money in ${rwf(r.previous.income)}, money out ${rwf(r.previous.expenses)}, ${r.previous.profit >= 0 ? "profit" : "loss"} ${rwf(Math.abs(r.previous.profit))}`);
  if (r.change.income !== null) L.push(`Money in changed ${r.change.income > 0 ? "+" : ""}${r.change.income}% from the previous month`);
  if (r.change.expenses !== null) L.push(`Money out changed ${r.change.expenses > 0 ? "+" : ""}${r.change.expenses}% from the previous month`);
  L.push(`Last 6 months: ${r.trend.map((t) => `${monthLabel(t.month)} ${t.profit >= 0 ? "profit" : "loss"} ${rwf(Math.abs(t.profit))}`).join("; ")}`);
  if (r.costTypes.length) L.push(`Where money went: ${r.costTypes.slice(0, 6).map((c) => `${c.name} ${rwf(c.amount)} (${c.share}%)`).join("; ")}`);
  if (r.incomeTypes.length) L.push(`Where money came from: ${r.incomeTypes.slice(0, 6).map((c) => `${c.name} ${rwf(c.amount)} (${c.share}%)`).join("; ")}`);
  if (r.stock.tracked) {
    L.push(`Stock: ${r.stock.items} items, worth ${rwf(r.stock.value)} at buying price`);
    if (r.stock.topOut.length) L.push(`Most sold or used: ${r.stock.topOut.map((t) => `${t.name} ${t.quantity}`).join("; ")}`);
    if (r.stock.out.length) L.push(`Out of stock: ${r.stock.out.map((i) => i.name).join(", ")}`);
    if (r.stock.low.length) L.push(`Low stock: ${r.stock.low.map((i) => `${i.name} (${i.left} left)`).join(", ")}`);
  } else L.push("Stock: not tracked in BizMind");
  if (r.team.active) L.push(`Team: ${r.team.active} active employees, salaries ${rwf(r.team.salaries)} a month`);
  if (r.watch.length) L.push(`Checked warnings: ${r.watch.map((w) => w.text).join(" ")}`);
  return L.join("\n");
}
