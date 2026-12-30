"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, FolderOpen, MessageSquare, RotateCcw, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { RecordDialog } from "@/components/business/record-dialog";
import { CashForecastChart } from "./charts";
import {
  forecastInputSchema, runAllScenarios, SCENARIO_LABEL, SCENARIO_RULES, SCENARIOS, type ForecastInput, type ForecastResult,
} from "@/lib/finance/calc";
import { deleteForecast, saveForecast } from "@/app/dashboard/finance/actions";
import { formatDate } from "@/lib/utils";

export type SavedForecast = { id: string; title: string; assumptions: unknown; updated_at: string; realisticProfit: number | null };

const FIELDS: { key: keyof ForecastInput; label: string; help: string; suffix: string }[] = [
  { key: "startingCash", label: "Money you have at the start", help: "Cash in hand, mobile money and bank", suffix: "RWF" },
  { key: "startupCost", label: "One-time startup costs", help: "Equipment, first stock, registration (0 if already open)", suffix: "RWF" },
  { key: "monthlySales", label: "Sales in the first month", help: "Money in from customers", suffix: "RWF" },
  { key: "salesGrowthPct", label: "Sales growth each month", help: "e.g. 5 means sales grow 5% a month; can be negative", suffix: "%" },
  { key: "monthlyFixedCosts", label: "Fixed costs each month", help: "Rent, salaries, transport, phone… (paid even with no sales)", suffix: "RWF" },
  { key: "variableCostPct", label: "Cost of what you sell", help: "Share of each sale spent on stock or materials", suffix: "% of sales" },
  { key: "months", label: "How many months", help: "1 to 36", suffix: "months" },
];

const rwf = (n: number) => `${Math.round(n).toLocaleString("en-US")} RWF`;
const toStrings = (i: ForecastInput) => Object.fromEntries(Object.entries(i).map(([k, v]) => [k, String(v)])) as Record<keyof ForecastInput, string>;
const clean = (v: string) => v.replace(/[\s,]/g, "");

/** Forecast: bad, normal and good cases from the user's numbers. All maths runs here and on the server, never by the AI. */
export function ForecastTool({ subject, subjectName, suggested, saved }: {
  subject: { business_id?: string; idea_id?: string };
  subjectName: string;
  suggested: ForecastInput;
  saved: SavedForecast[];
}) {
  const [values, setValues] = useState(() => toStrings(suggested));
  const [loaded, setLoaded] = useState<SavedForecast | null>(null);
  const [saving, setSaving] = useState(false);
  const [asNew, setAsNew] = useState(false);

  const parsed = useMemo(
    () => forecastInputSchema.safeParse(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, clean(v) === "" ? "0" : clean(v)]))),
    [values],
  );
  const results = useMemo(() => (parsed.success ? runAllScenarios(parsed.data) : null), [parsed]);
  const chartRows = useMemo(() => results
    ? results.realistic.rows.map((r, i) => ({ month: r.month, bad: results.pessimistic.rows[i].cash, normal: r.cash, good: results.optimistic.rows[i].cash }))
    : [], [results]);

  function open(f: SavedForecast) {
    const p = forecastInputSchema.safeParse(f.assumptions);
    if (!p.success) return;
    setValues(toStrings(p.data));
    setLoaded(f);
    document.getElementById("forecast")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const normal = results?.realistic;
  const askPrompt = normal && parsed.success
    ? `My ${parsed.data.months}-month forecast for ${subjectName.slice(0, 60)}: starting money ${rwf(parsed.data.startingCash)}, first-month sales ${rwf(parsed.data.monthlySales)}, fixed costs ${rwf(parsed.data.monthlyFixedCosts)}/month. Normal case: profit ${rwf(normal.totalProfit)}, money at the end ${rwf(normal.endCash)}${normal.cashRunsOutMonth !== null ? `, cash runs out in month ${normal.cashRunsOutMonth}` : ""}. Explain this simply and tell me how to improve it.`
    : "";
  const chatHref = `/dashboard/chat?${subject.business_id ? `business=${subject.business_id}` : `idea=${subject.idea_id}`}&prompt=${encodeURIComponent(askPrompt.slice(0, 500))}`;

  return (
    <Card id="forecast" className="scroll-mt-20">
      <CardHeader>
        <CardTitle className="text-base">Forecast: what could happen next?</CardTitle>
        <CardDescription>
          Change the numbers to see three cases. The figures are worked out with simple, fixed formulas, so you can check them.
          {loaded && <> Showing your saved forecast <strong>{loaded.title}</strong>.</>}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FIELDS.map((f) => (
            <div key={f.key} className="space-y-1">
              <Label htmlFor={`fc-${f.key}`} className="text-xs">{f.label}</Label>
              <div className="relative">
                <Input id={`fc-${f.key}`} inputMode="decimal" value={values[f.key]} className="pr-24"
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">{f.suffix}</span>
              </div>
              <p className="text-[11px] leading-tight text-muted-foreground">{f.help}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => { setAsNew(!loaded); setSaving(true); }} disabled={!parsed.success}>
            <Save className="h-4 w-4" /> {loaded ? "Save changes" : "Save forecast"}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => { setValues(toStrings(suggested)); setLoaded(null); }}>
            <RotateCcw className="h-4 w-4" /> Start again from my numbers
          </Button>
          {askPrompt && (
            <Link href={chatHref}><Button type="button" size="sm" variant="outline"><MessageSquare className="h-4 w-4" /> Ask BizMind to explain</Button></Link>
          )}
        </div>

        {!parsed.success ? (
          <p className="flex items-center gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {parsed.error.issues[0]?.path[0] ? `${FIELDS.find((f) => f.key === parsed.error.issues[0].path[0])?.label}: ` : ""}
            enter a number{parsed.error.issues[0]?.path[0] === "months" ? " from 1 to 36" : " (no letters)"}.
          </p>
        ) : results && (
          <>
            <div className="grid gap-3 md:grid-cols-3">
              {SCENARIOS.map((s) => <ScenarioCard key={s} r={results[s]} months={parsed.data.months} />)}
            </div>
            <div>
              <p className="mb-2 text-sm font-medium">Money you would have at the end of each month</p>
              <CashForecastChart rows={chartRows} />
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer text-xs text-muted-foreground">Show the normal case month by month</summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead><tr className="text-left text-muted-foreground">
                    <th className="py-1 font-medium">Month</th><th className="py-1 text-right font-medium">Sales</th>
                    <th className="py-1 text-right font-medium">Costs</th><th className="py-1 text-right font-medium">Profit</th>
                    <th className="py-1 text-right font-medium">Money at the end</th>
                  </tr></thead>
                  <tbody>
                    {results.realistic.rows.map((r) => (
                      <tr key={r.month} className="border-t">
                        <td className="py-1">{r.month}</td>
                        <td className="py-1 text-right tabular-nums">{rwf(r.sales)}</td>
                        <td className="py-1 text-right tabular-nums">{rwf(r.costs)}</td>
                        <td className={`py-1 text-right tabular-nums ${r.profit < 0 ? "text-destructive" : ""}`}>{rwf(r.profit)}</td>
                        <td className={`py-1 text-right tabular-nums ${r.cash < 0 ? "text-destructive" : ""}`}>{rwf(r.cash)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <p className="text-xs text-muted-foreground">
              How the cases are made: {SCENARIOS.map((s) => `${SCENARIO_LABEL[s]}: ${SCENARIO_RULES[s].note.toLowerCase()}`).join(" · ")}.
              Costs each month = fixed costs + cost of what you sell. These are estimates: check important numbers before you spend money.
            </p>
          </>
        )}

        {saved.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Saved forecasts</p>
            <div className="divide-y rounded-md border">
              {saved.map((f) => (
                <div key={f.id} className="flex items-center gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{f.title}</p>
                    <p className="text-xs text-muted-foreground">
                      Saved {formatDate(f.updated_at)}
                      {f.realisticProfit !== null && ` · normal case profit ${rwf(f.realisticProfit)}`}
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" className="h-10 shrink-0 md:h-8" onClick={() => open(f)}>
                    <FolderOpen className="h-4 w-4" /> Open
                  </Button>
                  <ConfirmAction
                    destructive variant="ghost" size="icon" className="h-10 w-10 shrink-0 text-destructive hover:text-destructive md:h-8 md:w-8"
                    ariaLabel={`Delete forecast ${f.title}`}
                    title="Delete this forecast?"
                    description={<p>The saved forecast <strong>{f.title}</strong> will be deleted. This can&apos;t be undone.</p>}
                    confirmLabel="Delete"
                    action={async () => { const r = await deleteForecast(f.id); if (r.ok && loaded?.id === f.id) setLoaded(null); return r; }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </ConfirmAction>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>

      <RecordDialog
        key={`${loaded?.id ?? "new"}-${saving}`}
        open={saving}
        onOpenChange={setSaving}
        title={loaded ? "Save this forecast" : "Save forecast"}
        description="Give it a name so you can find it later, for example “Normal year” or “With a second shop”."
        submitLabel="Save"
        action={async (fd) => { const r = await saveForecast(fd); if (r.ok && r.id) setLoaded({ id: r.id, title: String(fd.get("title")), assumptions: parsed.success ? parsed.data : null, updated_at: new Date().toISOString(), realisticProfit: normal?.totalProfit ?? null }); return r; }}
      >
        <input type="hidden" name="business_id" value={subject.business_id ?? ""} />
        <input type="hidden" name="idea_id" value={subject.idea_id ?? ""} />
        <input type="hidden" name="id" value={loaded && !asNew ? loaded.id : ""} />
        <input type="hidden" name="inputs" value={parsed.success ? JSON.stringify(parsed.data) : ""} />
        <div className="space-y-1.5">
          <Label htmlFor="fc-title">Name</Label>
          <Input id="fc-title" name="title" required minLength={2} maxLength={120} defaultValue={loaded && !asNew ? loaded.title : ""} placeholder="Normal year" />
        </div>
        {loaded && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={asNew} onChange={(e) => setAsNew(e.target.checked)} />
            Save as a new forecast (keep “{loaded.title}” as it is)
          </label>
        )}
      </RecordDialog>
    </Card>
  );
}

function ScenarioCard({ r, months }: { r: ForecastResult; months: number }) {
  const short = r.cashRunsOutMonth !== null;
  return (
    <div className={`rounded-lg border p-3 ${r.scenario === "realistic" ? "border-primary/50 bg-primary/5" : ""}`}>
      <p className="text-sm font-semibold">{SCENARIO_LABEL[r.scenario]}</p>
      <dl className="mt-2 space-y-1 text-xs">
        <Row label={`Profit over ${months} month${months === 1 ? "" : "s"}`} value={rwf(r.totalProfit)} bad={r.totalProfit < 0} />
        <Row label="Profit per month (average)" value={rwf(r.averageMonthlyProfit)} bad={r.averageMonthlyProfit < 0} />
        <Row label="Money at the end" value={rwf(r.endCash)} bad={r.endCash < 0} />
        <Row label="Lowest money" value={`${rwf(r.lowestCash)}${r.lowestCashMonth ? ` (month ${r.lowestCashMonth})` : ""}`} bad={r.lowestCash < 0} />
        <Row label="Sales needed to cover costs" value={r.breakEvenSales === null ? "Not possible" : `${rwf(r.breakEvenSales)} / month`} />
        <Row label="Startup cost paid back" value={r.paybackMonth ? `Month ${r.paybackMonth}` : "Not in this time"} />
      </dl>
      {short && (
        <p className="mt-2 flex items-start gap-1.5 rounded bg-destructive/10 p-2 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {r.cashRunsOutMonth === 0 ? "The startup costs are more than the money you have." : `Money runs out in month ${r.cashRunsOutMonth}.`}
        </p>
      )}
    </div>
  );
}

function Row({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={`text-right font-medium tabular-nums ${bad ? "text-destructive" : ""}`}>{value}</dd>
    </div>
  );
}
