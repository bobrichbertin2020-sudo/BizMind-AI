import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Calculator, Lightbulb, MessageSquare, Store } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DownloadButton } from "@/components/shared/download-button";
import { FinancePicker, type PickerItem } from "@/components/finance/finance-picker";
import { MonthlyMoneyChart } from "@/components/finance/charts";
import { ForecastTool, type SavedForecast } from "@/components/finance/forecast-tool";
import { BreakEvenTool } from "@/components/finance/break-even-tool";
import { CategoriesPanel } from "@/components/finance/categories-panel";
import {
  asPeriod, loadBusinessFinance, loadIdeaFinance, PERIOD_LABEL, type BusinessFinance, type CategoryTotal, type IdeaFinance, type Period,
} from "@/lib/finance/summary";
import type { FinancialForecast } from "@/types/database";

export const metadata = { title: "Money & Finance" };
export const dynamic = "force-dynamic";

const rwf = (n: number) => `${Math.round(n).toLocaleString("en-US")} RWF`;
const uuidRe = /^[0-9a-f-]{36}$/i;

function savedList(rows: FinancialForecast[]): SavedForecast[] {
  return rows.map((f) => {
    const p = (f.results as { realistic?: { totalProfit?: number } } | null)?.realistic?.totalProfit;
    return { id: f.id, title: f.title, assumptions: f.assumptions, updated_at: f.updated_at, realisticProfit: typeof p === "number" ? p : null };
  });
}

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ business?: string; idea?: string; period?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const [{ data: businesses }, { data: ideas }] = await Promise.all([
    supabase.from("businesses").select("id, name").eq("owner_id", user.id).order("created_at", { ascending: false }),
    supabase.from("business_ideas").select("id, title").eq("user_id", user.id).neq("status", "ARCHIVED").order("updated_at", { ascending: false }),
  ]);
  const items: PickerItem[] = [
    ...(businesses ?? []).map((b) => ({ kind: "business" as const, id: b.id, name: b.name })),
    ...(ideas ?? []).map((i) => ({ kind: "idea" as const, id: i.id, name: i.title })),
  ];

  const period = asPeriod(sp.period);
  let current: { kind: "business" | "idea"; id: string } | null =
    sp.business && uuidRe.test(sp.business) ? { kind: "business", id: sp.business }
      : sp.idea && uuidRe.test(sp.idea) ? { kind: "idea", id: sp.idea }
        : items[0] ? { kind: items[0].kind, id: items[0].id } : null;

  const header = (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Money & Finance</h1>
      <p className="mt-1 text-sm text-muted-foreground">Your profit, where money comes from and goes, and what could happen next.</p>
    </div>
  );

  if (!current) {
    return (
      <div className="max-w-5xl space-y-6">
        {header}
        <Card className="border-2 border-dashed">
          <CardContent className="flex flex-col items-center gap-4 py-14 text-center">
            <Calculator className="h-10 w-10 text-primary" />
            <div>
              <CardTitle className="mb-2 text-lg">Nothing to show yet</CardTitle>
              <CardDescription className="max-w-md">
                Save a business idea from the chat to see its planned money, or add your business to track real money in and out.
              </CardDescription>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Link href="/dashboard/chat"><Button><MessageSquare className="h-4 w-4" /> Find an idea with BizMind</Button></Link>
              <Link href="/dashboard/business/new"><Button variant="outline"><Store className="h-4 w-4" /> Add my business</Button></Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const business = current.kind === "business" ? await loadBusinessFinance(supabase, current.id, period) : null;
  const idea = current.kind === "idea" ? await loadIdeaFinance(supabase, current.id) : null;
  if (!business && !idea) current = null;

  // The picker must also list a business shared with the user (not owned)
  if (business && !items.some((i) => i.id === business.business.id)) items.unshift({ kind: "business", id: business.business.id, name: business.business.name });

  return (
    <div className="max-w-5xl space-y-6">
      {header}
      {current ? (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <FinancePicker items={items} current={current} period={period} />
          <div className="flex flex-wrap gap-2">
            {business && <>
              <DownloadButton href={`/api/export/finance?business=${business.business.id}&period=${period}&format=pdf`} kind="pdf" label="PDF report" />
              <DownloadButton href={`/api/export/finance?business=${business.business.id}&period=${period}&format=xlsx`} kind="excel" label="Excel" />
            </>}
            {idea && <>
              <DownloadButton href={`/api/export/finance?idea=${idea.idea.id}&format=pdf`} kind="pdf" label="PDF report" />
              <DownloadButton href={`/api/export/finance?idea=${idea.idea.id}&format=xlsx`} kind="excel" label="Excel" />
            </>}
          </div>
        </div>
      ) : (
        <Card><CardContent className="space-y-3 p-6 text-sm">
          <p>This business or idea wasn&apos;t found, or you can&apos;t open it.</p>
          <Link href="/dashboard/finance"><Button size="sm" variant="outline">Show my money</Button></Link>
        </CardContent></Card>
      )}

      {business && <BusinessView data={business} period={period} />}
      {idea && <IdeaView data={idea} />}
    </div>
  );
}

// ------------------------------------------------------------------
// A business: real money
// ------------------------------------------------------------------
function BusinessView({ data, period }: { data: BusinessFinance; period: Period }) {
  const { business, summary: s, chart, plan, categories, uses } = data;
  const biggest = s.byCategory.EXPENSE[0];
  const prompt = `My business ${business.name.slice(0, 60)} (${PERIOD_LABEL[period].toLowerCase()}): money in ${rwf(s.income)}, money out ${rwf(s.expenses)}, profit ${rwf(s.profit)}${biggest ? `. Biggest cost: ${biggest.name} (${biggest.share}%)` : ""}. Explain what these numbers mean and what I should improve.`;
  const perMonth = s.monthsInPeriod > 1 ? ` · ${rwf(s.averageIncome)} a month on average` : "";

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Money in" value={rwf(s.income)} note={`${PERIOD_LABEL[period]}${perMonth}`} />
        <Stat label="Money out" value={rwf(s.expenses)} note={s.monthsInPeriod > 1 ? `${rwf(s.averageExpenses)} a month on average` : PERIOD_LABEL[period]} />
        <Stat label="Profit" value={rwf(s.profit)} bad={s.profit < 0} note={s.profit < 0 ? "You spent more than you received" : "Money in minus money out"} />
        <Stat label="Profit margin" value={s.margin === null ? "—" : `${s.margin}%`} bad={(s.margin ?? 0) < 0}
          note={s.margin === null ? "No money in yet" : `You keep ${Math.max(0, Math.round(s.margin))} of every 100 RWF of sales`} />
      </div>

      {s.count === 0 && (
        <Card className="border-dashed"><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <p>No transactions in this period. Add the money you received and spent to see your profit here.</p>
          <Link href={`/dashboard/business/${business.id}`}><Button size="sm">Add transactions <ArrowRight className="h-4 w-4" /></Button></Link>
        </CardContent></Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Last 12 months</CardTitle>
          <CardDescription>Money in and money out each month.</CardDescription>
        </CardHeader>
        <CardContent><MonthlyMoneyChart months={chart} /></CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Breakdown title="Where the money goes" empty="No money out in this period." rows={s.byCategory.EXPENSE} />
        <Breakdown title="Where the money comes from" empty="No money in in this period." rows={s.byCategory.INCOME} />
      </div>

      {plan?.totals && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Planned vs real</CardTitle>
            <CardDescription>
              The plan from your idea <Link className="text-primary hover:underline" href={`/dashboard/ideas/${plan.idea.id}?tab=finance`}>{plan.idea.title}</Link>{" "}
              compared with your real average over the last 3 months.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PlannedVsReal planned={plan.totals} real={{ income: data.suggested.monthlySales, expenses: data.suggested.monthlyFixedCosts }} />
          </CardContent>
        </Card>
      )}

      <ForecastTool
        subject={{ business_id: business.id }}
        subjectName={business.name}
        suggested={data.suggested}
        saved={savedList(data.forecasts)}
      />
      <BreakEvenTool monthlyFixedCosts={data.suggested.monthlyFixedCosts} />
      <CategoriesPanel businessId={business.id} categories={categories.map((c) => ({ id: c.id, name: c.name, applies_to: c.applies_to, uses: uses[c.id] ?? 0 }))} />

      <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <p>Want help understanding these numbers?</p>
        <Link href={`/dashboard/chat?business=${business.id}&prompt=${encodeURIComponent(prompt.slice(0, 500))}`}>
          <Button size="sm"><MessageSquare className="h-4 w-4" /> Ask BizMind to explain</Button>
        </Link>
      </CardContent></Card>
    </>
  );
}

// ------------------------------------------------------------------
// An idea: planned money
// ------------------------------------------------------------------
function IdeaView({ data }: { data: IdeaFinance }) {
  const { idea, plan } = data;
  const t = plan.totals;
  const lines = (kind: string) => plan.lines.filter((l) => l.kind === kind);

  return (
    <>
      {idea.business_id && (
        <Card className="border-primary/40 bg-primary/5"><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <p>You started this idea as a business. See the real money there.</p>
          <Link href={`/dashboard/finance?business=${idea.business_id}`}><Button size="sm">Real money <ArrowRight className="h-4 w-4" /></Button></Link>
        </CardContent></Card>
      )}

      {t ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Startup costs" value={rwf(t.startup)} note={data.budget !== null ? `Your budget: ${rwf(data.budget)}` : "One-time costs to open"} bad={data.budget !== null && t.startup > data.budget} />
            <Stat label="Sales each month" value={rwf(t.monthlyRevenue)} note="Planned" />
            <Stat label="Costs each month" value={rwf(t.monthlyCosts)} note="Planned" />
            <Stat label="Profit each month" value={rwf(t.monthlyProfit)} bad={t.monthlyProfit < 0}
              note={t.breakEvenMonths ? `Startup costs paid back in about ${t.breakEvenMonths} months` : "Startup costs are not paid back"} />
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <LineList title="Startup costs" rows={lines("startup")} />
            <LineList title="Monthly costs" rows={lines("monthly_cost")} />
            <LineList title="Sales each month" rows={lines("revenue")} />
          </div>
          <p className="text-xs text-muted-foreground">
            These planned figures come from your idea&apos;s Money section.{" "}
            <Link className="text-primary hover:underline" href={`/dashboard/ideas/${idea.id}?tab=finance`}>Change them or ask BizMind to redo them</Link>.
          </p>
        </>
      ) : (
        <Card className="border-dashed"><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <p className="flex items-center gap-2"><Lightbulb className="h-4 w-4 text-primary" />
            {plan.status === "generating" ? "BizMind is still preparing this idea's money plan." : "This idea has no money plan yet."}{" "}
            You can still use the forecast below with your own numbers.
          </p>
          <Link href={`/dashboard/ideas/${idea.id}?tab=finance`}><Button size="sm" variant="outline">Open the idea</Button></Link>
        </CardContent></Card>
      )}

      <ForecastTool subject={{ idea_id: idea.id }} subjectName={idea.title} suggested={data.suggested} saved={savedList(data.forecasts)} />
      <BreakEvenTool monthlyFixedCosts={data.suggested.monthlyFixedCosts} />
    </>
  );
}

// ------------------------------------------------------------------
function Stat({ label, value, note, bad }: { label: string; value: string; note?: string; bad?: boolean }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={`mt-1 text-lg font-bold tabular-nums ${bad ? "text-destructive" : ""}`}>{value}</p>
        {note && <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">{note}</p>}
      </CardContent>
    </Card>
  );
}

function Breakdown({ title, rows, empty }: { title: string; rows: CategoryTotal[]; empty: string }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : (
          <ul className="space-y-3">
            {rows.slice(0, 8).map((r) => (
              <li key={r.id ?? "none"}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate">{r.name}</span>
                  <span className="shrink-0 tabular-nums">{rwf(r.amount)} <span className="text-xs text-muted-foreground">· {r.share}%</span></span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, Math.min(100, r.share))}%` }} />
                </div>
              </li>
            ))}
            {rows.length > 8 && <li className="text-xs text-muted-foreground">+ {rows.length - 8} more in the downloads</li>}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function PlannedVsReal({ planned, real }: {
  planned: { monthlyRevenue: number; monthlyCosts: number; monthlyProfit: number };
  real: { income: number; expenses: number };
}) {
  const rows = [
    { label: "Sales each month", plan: planned.monthlyRevenue, real: real.income, higherIsGood: true },
    { label: "Costs each month", plan: planned.monthlyCosts, real: real.expenses, higherIsGood: false },
    { label: "Profit each month", plan: planned.monthlyProfit, real: real.income - real.expenses, higherIsGood: true },
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-muted-foreground">
          <th className="py-1.5 font-medium" /><th className="py-1.5 text-right font-medium">Planned</th>
          <th className="py-1.5 text-right font-medium">Real</th><th className="py-1.5 text-right font-medium">Difference</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => {
            const diff = r.real - r.plan;
            const good = r.higherIsGood ? diff >= 0 : diff <= 0;
            return (
              <tr key={r.label} className="border-t">
                <td className="py-1.5">{r.label}</td>
                <td className="py-1.5 text-right tabular-nums">{rwf(r.plan)}</td>
                <td className="py-1.5 text-right tabular-nums">{rwf(r.real)}</td>
                <td className={`py-1.5 text-right tabular-nums ${good ? "" : "text-destructive"}`}>
                  {diff > 0 ? "+" : ""}{rwf(diff)} <span className="text-xs">{good ? "✓ better" : "worse"}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function LineList({ title, rows }: { title: string; rows: { id: string; label: string; amount: number; note: string | null }[] }) {
  const total = rows.reduce((s, r) => s + r.amount, 0);
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
      <CardContent>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : (
          <ul className="space-y-1.5 text-sm">
            {rows.map((r) => (
              <li key={r.id} className="flex justify-between gap-2">
                <span className="min-w-0">{r.label}</span>
                <span className="shrink-0 tabular-nums">{rwf(r.amount)}</span>
              </li>
            ))}
            <li className="flex justify-between gap-2 border-t pt-1.5 font-semibold"><span>Total</span><span className="tabular-nums">{rwf(total)}</span></li>
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
