import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { Pdf, rwf } from "@/lib/export/pdf";
import { buildXlsx, fileResponse, safeFileName, today, type XlsxSheet } from "@/lib/export/xlsx";
import { asMonth, loadMonthlyReport, monthLabel } from "@/lib/reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidRe = /^[0-9a-f-]{36}$/i;

/** Monthly business report. ?business=<id>&month=YYYY-MM&format=pdf|xlsx. Row-level security decides access. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const format = url.searchParams.get("format") === "xlsx" ? "xlsx" : "pdf";
  const businessId = url.searchParams.get("business") ?? "";
  const month = asMonth(url.searchParams.get("month"));
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
  if (!uuidRe.test(businessId)) return NextResponse.json({ error: "Choose a business" }, { status: 400 });

  const r = await loadMonthlyReport(supabase, businessId, month);
  if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const m = r.money;
  const title = `${monthLabel(month)}${r.isCurrentMonth ? " (so far)" : ""}`;
  const summary = r.summaries[0]?.parsed ?? null;
  const file = `${safeFileName(r.business.name, "business")}-report-${month}`;

  if (format === "xlsx") {
    const sheets: XlsxSheet[] = [
      {
        name: "Summary",
        columns: [{ header: "Item", width: 34 }, { header: "Value", width: 24 }],
        rows: [
          ["Business", r.business.name], ["Month", title],
          ["Money in (RWF)", m.income], ["Money out (RWF)", m.expenses], ["Profit (RWF)", m.profit],
          ["Profit margin (%)", m.margin], ["Money records", m.count], ["Days with records", m.daysWithRecords],
          ["Money in last month (RWF)", r.previous.income], ["Money out last month (RWF)", r.previous.expenses], ["Profit last month (RWF)", r.previous.profit],
          ["Change in money in (%)", r.change.income], ["Change in money out (%)", r.change.expenses],
          ["Stock value today (RWF)", r.stock.tracked ? r.stock.value : null], ["Active employees", r.team.active], ["Monthly pay (RWF)", r.team.salaries],
          ["Downloaded on", today()],
        ],
      },
      {
        name: "Last 6 months",
        columns: [{ header: "Month", width: 16 }, { header: "Money in (RWF)", kind: "money", width: 16 }, { header: "Money out (RWF)", kind: "money", width: 16 }, { header: "Profit (RWF)", kind: "money", width: 16 }, { header: "Records", kind: "number", width: 10 }],
        rows: r.trend.map((t) => [monthLabel(t.month), t.income, t.expenses, t.profit, t.count]),
      },
      {
        name: "By type",
        columns: [{ header: "In / out", width: 11 }, { header: "Type", width: 26 }, { header: "Amount (RWF)", kind: "money", width: 16 }, { header: "Share (%)", kind: "number", width: 10 }],
        rows: [
          ...r.costTypes.map((c) => ["Money out", c.name, c.amount, c.share]),
          ...r.incomeTypes.map((c) => ["Money in", c.name, c.amount, c.share]),
        ],
      },
      {
        name: "Things to watch",
        columns: [{ header: "Level", width: 10 }, { header: "What", width: 90 }],
        rows: r.watch.map((w) => [w.level === "bad" ? "Problem" : w.level === "warn" ? "Watch" : "Note", w.text]),
      },
    ];
    if (summary) {
      sheets.push({
        name: "BizMind summary",
        columns: [{ header: "Part", width: 14 }, { header: "Text", width: 100 }],
        rows: [
          ["Summary", summary.summary],
          ...summary.wins.map((x) => ["Went well", x]), ...summary.watch.map((x) => ["To watch", x]), ...summary.next_steps.map((x) => ["Next month", x]),
          ["Written", r.summaries[0].created_at.slice(0, 10)],
        ],
      });
    }
    return fileResponse(await buildXlsx(sheets), file, "xlsx");
  }

  const pdf = new Pdf(r.business.name, `Monthly report · ${title}`);
  pdf.heading("Money");
  pdf.facts([
    ["Money in", `${rwf(m.income)}${r.change.income !== null && !r.isCurrentMonth ? ` (${r.change.income > 0 ? "+" : ""}${r.change.income}% vs last month)` : ""}`],
    ["Money out", `${rwf(m.expenses)}${r.change.expenses !== null && !r.isCurrentMonth ? ` (${r.change.expenses > 0 ? "+" : ""}${r.change.expenses}% vs last month)` : ""}`],
    [m.profit >= 0 ? "Profit" : "Loss", rwf(Math.abs(m.profit))],
    ["Profit margin", m.margin === null ? "-" : `${m.margin}%`],
    ["Money records", `${m.count} on ${m.daysWithRecords} days`],
  ]);
  if (r.watch.length) { pdf.subheading("Things to watch"); pdf.bullets(r.watch.map((w) => w.text)); }
  if (summary) {
    pdf.heading("BizMind's summary");
    pdf.paragraph(summary.summary);
    if (summary.wins.length) { pdf.subheading("Went well"); pdf.bullets(summary.wins); }
    if (summary.watch.length) { pdf.subheading("To watch"); pdf.bullets(summary.watch); }
    if (summary.next_steps.length) { pdf.subheading("Next month"); pdf.bullets(summary.next_steps); }
    pdf.paragraph("Written by BizMind from the numbers in this report only.", { muted: true });
  }
  pdf.heading("Last 6 months");
  pdf.table(
    [{ header: "Month", width: 1.2 }, { header: "Money in", width: 1.2, align: "right" }, { header: "Money out", width: 1.2, align: "right" }, { header: "Profit", width: 1.2, align: "right" }],
    r.trend.map((t) => [monthLabel(t.month), rwf(t.income), rwf(t.expenses), rwf(t.profit)]),
  );
  for (const [rows, head] of [[r.costTypes, "Where the money went"], [r.incomeTypes, "Where the money came from"]] as const) {
    if (!rows.length) continue;
    pdf.subheading(head);
    pdf.table([{ header: "Type", width: 2.2 }, { header: "Amount", width: 1.3, align: "right" }, { header: "Share", width: 0.7, align: "right" }],
      rows.map((c) => [c.name, rwf(c.amount), `${c.share}%`]));
  }
  if (r.stock.tracked) {
    pdf.heading("Stock");
    pdf.facts([
      ["Items", r.stock.items], ["Stock value today", rwf(r.stock.value)],
      ["This month", `${r.stock.moves.in} stock in, ${r.stock.moves.out} stock out, ${r.stock.moves.count} counts`],
    ]);
    if (r.stock.topOut.length) { pdf.subheading("Most sold or used"); pdf.bullets(r.stock.topOut.map((t) => `${t.name}: ${t.quantity}`)); }
  }
  if (r.team.active) {
    pdf.heading("Team");
    pdf.facts([["Active employees", r.team.active], ["Monthly pay", rwf(r.team.salaries)]]);
  }
  return fileResponse(await pdf.finish(r.business.name), file, "pdf");
}
