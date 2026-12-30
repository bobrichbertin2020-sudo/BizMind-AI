import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, BarChart3, Info, MessageSquare, Package, Sparkles, Store, Users, XCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DownloadButton } from "@/components/shared/download-button";
import { MonthlyMoneyChart } from "@/components/finance/charts";
import { SectionContent } from "@/components/ideas/section-views";
import { DeleteSummaryButton, ReportPicker, WriteSummaryButton, type ReportPickerItem } from "@/components/reports/report-controls";
import { asMonth, loadMonthlyReport, monthLabel, recentMonths, type MonthlyReport, type TypeTotal, type Watch } from "@/lib/reports";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

const rwf = (n: number) => `${Math.round(n).toLocaleString("en-US")} RWF`;
const uuidRe = /^[0-9a-f-]{36}$/i;

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ business?: string; idea?: string; month?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const [{ data: businesses }, { data: ideas }] = await Promise.all([
    supabase.from("businesses").select("id, name").eq("owner_id", user.id).order("created_at", { ascending: false }),
    supabase.from("business_ideas").select("id, title").eq("user_id", user.id).neq("status", "ARCHIVED").order("updated_at", { ascending: false }),
  ]);
  const items: ReportPickerItem[] = [
    ...(businesses ?? []).map((b) => ({ kind: "business" as const, id: b.id, name: b.name })),
    ...(ideas ?? []).map((i) => ({ kind: "idea" as const, id: i.id, name: i.title })),
  ];
  let current: { kind: "business" | "idea"; id: string } | null =
    sp.business && uuidRe.test(sp.business) ? { kind: "business", id: sp.business }
      : sp.idea && uuidRe.test(sp.idea) ? { kind: "idea", id: sp.idea }
        : items[0] ? { kind: items[0].kind, id: items[0].id } : null;
  const month = asMonth(sp.month);

  const header = (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Reports</h1>
      <p className="mt-1 text-sm text-muted-foreground">How your business did each month, what to watch, and what to do next.</p>
    </div>
  );

  if (!current) {
    return (
      <div className="max-w-5xl space-y-6">
        {header}
        <Card className="border-2 border-dashed">
          <CardContent className="flex flex-col items-center gap-4 py-14 text-center">
            <BarChart3 className="h-10 w-10 text-primary" />
            <div>
              <CardTitle className="mb-2 text-lg">Nothing to report yet</CardTitle>
              <CardDescription className="max-w-md">Add your business and record sales and costs to get a monthly report, or save an idea from the chat to see its feasibility report.</CardDescription>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Link href="/dashboard/business/new"><Button><Store className="h-4 w-4" /> Add my business</Button></Link>
              <Link href="/dashboard/chat"><Button variant="outline"><MessageSquare className="h-4 w-4" /> Find an idea with BizMind</Button></Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const report = current.kind === "business" ? await loadMonthlyReport(supabase, current.id, month) : null;
  let idea: { id: string; title: string; content: unknown; status: string; versionDate: string | null } | null = null;
  if (current.kind === "idea") {
    const { data: i } = await supabase.from("business_ideas").select("id, title").eq("id", current.id).maybeSingle();
    if (i) {
      const { data: sec } = await supabase.from("idea_sections").select("status, current_version_id").eq("idea_id", i.id).eq("section_type", "report").maybeSingle();
      const { data: v } = sec?.current_version_id
        ? await supabase.from("idea_section_versions").select("content, created_at").eq("id", sec.current_version_id).maybeSingle()
        : { data: null };
      idea = { id: i.id, title: i.title, content: v?.content ?? null, status: sec?.status ?? "pending", versionDate: v?.created_at ?? null };
    }
  }
  if (!report && !idea) current = null;
  if (report && !items.some((i) => i.id === report.business.id)) items.unshift({ kind: "business", id: report.business.id, name: report.business.name });

  const months = recentMonths().map((m, i) => ({ value: m, label: i === 0 ? `${monthLabel(m)} (so far)` : monthLabel(m) }));
  if (!months.some((m) => m.value === month)) months.push({ value: month, label: monthLabel(month) });

  return (
    <div className="max-w-5xl space-y-6">
      {header}
      {current ? (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <ReportPicker items={items} current={current} month={month} months={months} />
          {report && (
            <div className="flex flex-wrap gap-2">
              <DownloadButton href={`/api/export/reports?business=${report.business.id}&month=${month}&format=pdf`} kind="pdf" label="PDF report" />
              <DownloadButton href={`/api/export/reports?business=${report.business.id}&month=${month}&format=xlsx`} kind="excel" label="Excel" />
            </div>
          )}
          {idea?.content != null && <DownloadButton href={`/api/export/ideas/${idea.id}/pdf`} kind="pdf" label="PDF" />}
        </div>
      ) : (
        <Card><CardContent className="space-y-3 p-6 text-sm">
          <p>This business or idea wasn&apos;t found, or you can&apos;t open it.</p>
          <Link href="/dashboard/reports"><Button size="sm" variant="outline">Show my reports</Button></Link>
        </CardContent></Card>
      )}
      {report && <BusinessReportView r={report} />}
      {idea && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Feasibility report: {idea.title}</CardTitle>
            <CardDescription>
              {idea.versionDate ? `BizMind's view of this idea, written ${formatDate(idea.versionDate)}.` : "BizMind's view of whether this idea can work."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {idea.content != null
              ? <SectionContent type="report" content={idea.content as never} financeLines={[]} inventoryLines={[]} />
              : <p className="text-sm text-muted-foreground">{idea.status === "generating" ? "BizMind is writing this report now." : "There is no report for this idea yet."}</p>}
            <Link href={`/dashboard/ideas/${idea.id}?tab=report`}><Button size="sm" variant="outline">Open the idea</Button></Link>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Change({ value, goodWhenUp }: { value: number | null; goodWhenUp: boolean }) {
  if (value === null) return null;
  const good = value === 0 ? null : (value > 0) === goodWhenUp;
  const color = good === null ? "text-muted-foreground" : good ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400";
  return <span className={`text-xs ${color}`}>{value > 0 ? "+" : ""}{value}% vs last month</span>;
}

function Tile({ label, value, extra, tone }: { label: string; value: string; extra?: React.ReactNode; tone?: "bad" | "good" }) {
  const color = tone === "bad" ? "text-red-600 dark:text-red-400" : tone === "good" ? "text-green-700 dark:text-green-400" : "";
  return (
    <Card><CardContent className="p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${color}`}>{value}</p>
      {extra && <div className="mt-0.5">{extra}</div>}
    </CardContent></Card>
  );
}

const WATCH_ICON: Record<Watch["level"], React.ReactNode> = {
  bad: <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-label="Problem" />,
  warn: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-label="Watch" />,
  info: <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="Note" />,
};

function TypeList({ title, rows, empty }: { title: string; rows: TypeTotal[]; empty: string }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
      <CardContent>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : (
          <div className="space-y-2">
            {rows.slice(0, 8).map((r) => (
              <div key={r.name} className="space-y-1">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate">{r.name}</span>
                  <span className="shrink-0 tabular-nums">{rwf(r.amount)} <span className="text-xs text-muted-foreground">({r.share}%)</span></span>
                </div>
                <div className="h-1.5 rounded-full bg-muted" aria-hidden><div className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.min(100, r.share)}%` }} /></div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function BusinessReportView({ r }: { r: MonthlyReport }) {
  const m = r.money;
  const latest = r.summaries[0];
  const canWrite = m.count > 0 || r.stock.tracked;
  const ask = `Look at my business "${r.business.name}" for ${monthLabel(r.month)}: money in ${rwf(m.income)}, money out ${rwf(m.expenses)}, ${m.profit >= 0 ? "profit" : "loss"} ${rwf(Math.abs(m.profit))}. What should I do next month?`;

  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{monthLabel(r.month)}{r.isCurrentMonth ? " (so far)" : ""}</h2>
        <p className="text-xs text-muted-foreground">{m.count} money record{m.count === 1 ? "" : "s"} on {m.daysWithRecords} day{m.daysWithRecords === 1 ? "" : "s"}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Money in" value={rwf(m.income)} extra={!r.isCurrentMonth && <Change value={r.change.income} goodWhenUp />} />
        <Tile label="Money out" value={rwf(m.expenses)} extra={!r.isCurrentMonth && <Change value={r.change.expenses} goodWhenUp={false} />} />
        <Tile label={m.profit >= 0 ? "Profit" : "Loss"} value={rwf(Math.abs(m.profit))} tone={m.count === 0 ? undefined : m.profit >= 0 ? "good" : "bad"}
          extra={<span className="text-xs text-muted-foreground">Last month: {r.previous.profit >= 0 ? "" : "-"}{rwf(Math.abs(r.previous.profit))}</span>} />
        <Tile label="Profit margin" value={m.margin === null ? "-" : `${m.margin}%`} extra={<span className="text-xs text-muted-foreground">Of each 100 RWF in</span>} />
      </div>

      {r.watch.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Things to watch</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {r.watch.map((w) => <p key={w.text} className="flex gap-2 text-sm">{WATCH_ICON[w.level]}<span>{w.text}</span></p>)}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm"><Sparkles className="h-4 w-4 text-primary" /> BizMind&apos;s summary</CardTitle>
            <CardDescription className="mt-1">Written from the numbers on this page only. BizMind does not change or guess any number.</CardDescription>
          </div>
          {latest && (
            <div className="flex flex-wrap items-start gap-2">
              <WriteSummaryButton businessId={r.business.id} month={r.month} again />
              <DeleteSummaryButton id={latest.id} businessId={r.business.id} />
            </div>
          )}
        </CardHeader>
        <CardContent>
          {latest?.parsed ? (
            <div className="space-y-4 text-sm">
              <p>{latest.parsed.summary}</p>
              <div className="grid gap-4 md:grid-cols-3">
                {([["Went well", latest.parsed.wins], ["To watch", latest.parsed.watch], ["Next month", latest.parsed.next_steps]] as const).map(([t, list]) => list.length > 0 && (
                  <div key={t}>
                    <p className="mb-1 font-medium">{t}</p>
                    <ul className="list-disc space-y-1 pl-5 text-muted-foreground">{list.map((x) => <li key={x}>{x}</li>)}</ul>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Written {formatDate(latest.created_at)}{r.summaries.length > 1 ? ` · ${r.summaries.length} versions for this month` : ""}. Check it against the numbers above.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                {canWrite ? "Get a short, simple summary of this month: what went well, what to watch and what to do next." : "Add sales and costs for this month first, then BizMind can write a summary."}
              </p>
              <WriteSummaryButton businessId={r.business.id} month={r.month} disabled={!canWrite} />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Last 6 months</CardTitle></CardHeader>
        <CardContent><MonthlyMoneyChart months={r.trend} /></CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <TypeList title="Where the money went" rows={r.costTypes} empty="No money out this month." />
        <TypeList title="Where the money came from" rows={r.incomeTypes} empty="No money in this month." />
      </div>

      {r.biggest.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Biggest records</CardTitle></CardHeader>
          <CardContent className="divide-y">
            {r.biggest.map((t, i) => (
              <div key={i} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{t.description || (t.type === "INCOME" ? "Money in" : "Money out")}</p>
                  <p className="text-xs text-muted-foreground">{formatDate(t.date)}</p>
                </div>
                <span className={`shrink-0 text-sm font-semibold tabular-nums ${t.type === "INCOME" ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}>
                  {t.type === "INCOME" ? "+" : "-"}{rwf(t.amount)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Package className="h-4 w-4" /> Stock</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {!r.stock.tracked ? (
              <>
                <p className="text-muted-foreground">You don&apos;t track stock in BizMind yet.</p>
                <Link href={`/dashboard/inventory?business=${r.business.id}`}><Button size="sm" variant="outline"><Package className="h-4 w-4" /> Add items</Button></Link>
              </>
            ) : (
              <>
                <p>{r.stock.items} items, worth {rwf(r.stock.value)} at buying price (today).</p>
                <p className="text-muted-foreground">This month: {r.stock.moves.in} stock in, {r.stock.moves.out} stock out, {r.stock.moves.count} counts.</p>
                {r.stock.topOut.length > 0 && (
                  <div>
                    <p className="font-medium">Most sold or used</p>
                    <ul className="list-disc pl-5 text-muted-foreground">{r.stock.topOut.map((t) => <li key={t.name}>{t.name}: {t.quantity}{t.value > 0 ? ` (about ${rwf(t.value)} at selling price)` : ""}</li>)}</ul>
                  </div>
                )}
                <Link href={`/dashboard/inventory?business=${r.business.id}`}><Button size="sm" variant="outline" className="mt-1"><Package className="h-4 w-4" /> Open inventory</Button></Link>
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Users className="h-4 w-4" /> Team</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {r.team.active === 0 ? <p className="text-muted-foreground">No employees added.</p> : (
              <p>{r.team.active} active employee{r.team.active === 1 ? "" : "s"}{r.team.salaries > 0 ? `, monthly pay ${rwf(r.team.salaries)}` : ""}.</p>
            )}
            <Link href={`/dashboard/chat?business=${r.business.id}&prompt=${encodeURIComponent(ask.slice(0, 500))}`}>
              <Button size="sm" variant="outline" className="mt-1"><MessageSquare className="h-4 w-4" /> Ask BizMind about this month</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
