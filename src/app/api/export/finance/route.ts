import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { Pdf, rwf } from "@/lib/export/pdf";
import { buildXlsx, fileResponse, safeFileName, today, type XlsxSheet } from "@/lib/export/xlsx";
import {
  asPeriod, loadBusinessFinance, loadIdeaFinance, PERIOD_LABEL, type FinanceSummary,
} from "@/lib/finance/summary";
import { forecastInputSchema, runAllScenarios, SCENARIO_LABEL, SCENARIO_RULES, SCENARIOS } from "@/lib/finance/calc";
import type { FinancialForecast } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KIND: Record<string, string> = { startup: "Startup cost", monthly_cost: "Monthly cost", revenue: "Monthly sales" };
const uuidRe = /^[0-9a-f-]{36}$/i;

/** Saved forecasts, worked out again from their inputs (the same formulas as the page). */
function forecastRows(forecasts: FinancialForecast[]) {
  return forecasts.flatMap((f) => {
    const p = forecastInputSchema.safeParse(f.assumptions);
    if (!p.success) return [];
    return [{ f, input: p.data, results: runAllScenarios(p.data) }];
  });
}

/**
 * Money & Finance report. ?business=<id>&period=<month|3m|12m|all> or ?idea=<id>, and &format=pdf|xlsx.
 * Row-level security decides who may read it.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const format = url.searchParams.get("format") === "xlsx" ? "xlsx" : "pdf";
  const businessId = url.searchParams.get("business");
  const ideaId = url.searchParams.get("idea");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });

  if (businessId && uuidRe.test(businessId)) {
    const period = asPeriod(url.searchParams.get("period"));
    const data = await loadBusinessFinance(supabase, businessId, period);
    if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const { business, summary: s, transactions, categories } = data;
    const names = new Map(categories.map((c) => [c.id, c.name]));
    const saved = forecastRows(data.forecasts);
    const file = `${safeFileName(business.name, "business")}-money-${period}`;

    if (format === "xlsx") {
      const sheets: XlsxSheet[] = [
        {
          name: "Summary",
          columns: [{ header: "Item", width: 32 }, { header: "Value", width: 24 }],
          rows: [
            ["Business", business.name], ["Period", PERIOD_LABEL[period]],
            ["Money in (RWF)", s.income], ["Money out (RWF)", s.expenses], ["Profit (RWF)", s.profit],
            ["Profit margin (%)", s.margin], ["Average money in per month (RWF)", s.averageIncome],
            ["Average money out per month (RWF)", s.averageExpenses], ["Transactions", s.count], ["Downloaded on", today()],
          ],
        },
        monthSheet(s),
        ...categorySheets(s),
        {
          name: "Transactions",
          columns: [
            { header: "Date", kind: "date", width: 12 }, { header: "In / out", width: 11 }, { header: "Type", width: 22 },
            { header: "Amount (RWF)", kind: "money", width: 16 }, { header: "Description", width: 40 }, { header: "Reference", width: 18 },
          ],
          rows: transactions.map((t) => [t.transaction_date, t.type === "INCOME" ? "Money in" : t.type === "EXPENSE" ? "Money out" : "Transfer",
            t.category_id ? names.get(t.category_id) ?? null : null, t.amount, t.description, t.reference]),
        },
        ...forecastSheets(saved),
      ];
      return fileResponse(await buildXlsx(sheets), file, "xlsx");
    }

    const pdf = new Pdf(business.name, `Money & Finance · ${PERIOD_LABEL[period]}`);
    pdf.heading("Summary");
    pdf.facts([
      ["Money in", rwf(s.income)], ["Money out", rwf(s.expenses)], ["Profit", rwf(s.profit)],
      ["Profit margin", s.margin === null ? "-" : `${s.margin}%`],
      ["Average per month", `${rwf(s.averageIncome)} in, ${rwf(s.averageExpenses)} out`],
      ["Transactions", s.count],
    ]);
    pdf.subheading("Month by month");
    pdf.table(
      [{ header: "Month", width: 1 }, { header: "Money in", width: 1.3, align: "right" }, { header: "Money out", width: 1.3, align: "right" }, { header: "Profit", width: 1.3, align: "right" }],
      [...s.months].reverse().map((m) => [m.month, rwf(m.income), rwf(m.expenses), rwf(m.profit)]),
      ["Total", rwf(s.income), rwf(s.expenses), rwf(s.profit)],
    );
    for (const [type, title] of [["EXPENSE", "Where the money goes"], ["INCOME", "Where the money comes from"]] as const) {
      const rows = s.byCategory[type];
      if (!rows.length) continue;
      pdf.subheading(title);
      pdf.table(
        [{ header: "Type", width: 2.2 }, { header: "Transactions", width: 0.9, align: "right" }, { header: "Amount", width: 1.3, align: "right" }, { header: "Share", width: 0.7, align: "right" }],
        rows.map((r) => [r.name, r.count, rwf(r.amount), `${r.share}%`]),
      );
    }
    if (data.plan?.totals) {
      const p = data.plan.totals;
      pdf.heading("Planned vs real (last 3 months average)");
      pdf.table(
        [{ header: "", width: 1.6 }, { header: "Planned", width: 1.2, align: "right" }, { header: "Real", width: 1.2, align: "right" }],
        [
          ["Sales each month", rwf(p.monthlyRevenue), rwf(data.suggested.monthlySales)],
          ["Costs each month", rwf(p.monthlyCosts), rwf(data.suggested.monthlyFixedCosts)],
          ["Profit each month", rwf(p.monthlyProfit), rwf(data.suggested.monthlySales - data.suggested.monthlyFixedCosts)],
        ],
      );
    }
    forecastPdf(pdf, saved);
    return fileResponse(await pdf.finish(business.name), file, "pdf");
  }

  if (ideaId && uuidRe.test(ideaId)) {
    const data = await loadIdeaFinance(supabase, ideaId);
    if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const { idea, plan } = data;
    const t = plan.totals;
    const saved = forecastRows(data.forecasts);
    const file = `${safeFileName(idea.title, "idea")}-money-plan`;

    if (format === "xlsx") {
      const sheets: XlsxSheet[] = [
        {
          name: "Summary",
          columns: [{ header: "Item", width: 32 }, { header: "Value", width: 24 }],
          rows: [
            ["Idea", idea.title], ["Location", idea.location], ["Your budget (RWF)", data.budget],
            ["Startup costs (RWF)", t?.startup ?? null], ["Sales each month (RWF)", t?.monthlyRevenue ?? null],
            ["Costs each month (RWF)", t?.monthlyCosts ?? null], ["Profit each month (RWF)", t?.monthlyProfit ?? null],
            ["Months to pay back startup costs", t?.breakEvenMonths ?? null], ["Downloaded on", today()],
          ],
        },
        {
          name: "Planned money",
          columns: [{ header: "Kind", width: 16 }, { header: "Item", width: 36 }, { header: "Amount (RWF)", kind: "money", width: 16 }, { header: "Note", width: 40 }],
          rows: plan.lines.map((l) => [KIND[l.kind] ?? l.kind, l.label, l.amount, l.note]),
        },
        ...forecastSheets(saved),
      ];
      return fileResponse(await buildXlsx(sheets), file, "xlsx");
    }

    const pdf = new Pdf(idea.title, [idea.location || "Rwanda", "Money plan"].join(" · "));
    if (t) {
      pdf.heading("Planned money");
      pdf.facts([
        ["Your budget", data.budget !== null ? rwf(data.budget) : null], ["Startup costs", rwf(t.startup)],
        ["Sales each month", rwf(t.monthlyRevenue)], ["Costs each month", rwf(t.monthlyCosts)], ["Profit each month", rwf(t.monthlyProfit)],
        ["Startup costs paid back", t.breakEvenMonths ? `in about ${t.breakEvenMonths} months` : "not with these numbers"],
      ]);
      for (const kind of ["startup", "monthly_cost", "revenue"] as const) {
        const rows = plan.lines.filter((l) => l.kind === kind);
        if (!rows.length) continue;
        pdf.subheading(kind === "startup" ? "Startup costs" : kind === "monthly_cost" ? "Monthly costs" : "Sales each month");
        pdf.table(
          [{ header: "Item", width: 2.4 }, { header: "Amount", width: 1.2, align: "right" }],
          rows.map((l) => [l.label, rwf(l.amount)]),
          ["Total", rwf(rows.reduce((a, l) => a + l.amount, 0))],
        );
      }
    } else {
      pdf.paragraph("This idea has no money plan yet. Open the idea in BizMind to create one.", { muted: true });
    }
    forecastPdf(pdf, saved);
    return fileResponse(await pdf.finish(idea.title), file, "pdf");
  }

  return NextResponse.json({ error: "Choose a business or an idea" }, { status: 400 });
}

function monthSheet(s: FinanceSummary): XlsxSheet {
  return {
    name: "By month",
    columns: [{ header: "Month", width: 12 }, { header: "Money in (RWF)", kind: "money", width: 18 }, { header: "Money out (RWF)", kind: "money", width: 18 }, { header: "Profit (RWF)", kind: "money", width: 18 }],
    rows: [...s.months].reverse().map((m) => [m.month, m.income, m.expenses, m.profit]),
  };
}

function categorySheets(s: FinanceSummary): XlsxSheet[] {
  return (["EXPENSE", "INCOME"] as const).map((type) => ({
    name: type === "EXPENSE" ? "Money out by type" : "Money in by type",
    columns: [{ header: "Type", width: 28 }, { header: "Transactions", kind: "number", width: 14 }, { header: "Amount (RWF)", kind: "money", width: 18 }, { header: "Share (%)", kind: "number", width: 12 }],
    rows: s.byCategory[type].map((r) => [r.name, r.count, r.amount, r.share]),
  }));
}

function forecastSheets(saved: ReturnType<typeof forecastRows>): XlsxSheet[] {
  if (!saved.length) return [];
  return [{
    name: "Forecasts",
    columns: [
      { header: "Forecast", width: 26 }, { header: "Case", width: 14 }, { header: "Months", kind: "number", width: 9 },
      { header: "Starting money (RWF)", kind: "money", width: 18 }, { header: "Startup costs (RWF)", kind: "money", width: 18 },
      { header: "First-month sales (RWF)", kind: "money", width: 18 }, { header: "Sales growth (%/month)", kind: "number", width: 14 },
      { header: "Fixed costs (RWF/month)", kind: "money", width: 18 }, { header: "Cost of sales (%)", kind: "number", width: 12 },
      { header: "Total profit (RWF)", kind: "money", width: 18 }, { header: "Money at the end (RWF)", kind: "money", width: 18 },
      { header: "Money runs out (month)", kind: "number", width: 14 }, { header: "Startup paid back (month)", kind: "number", width: 14 },
    ],
    rows: saved.flatMap(({ f, input, results }) => SCENARIOS.map((sc) => [
      f.title, SCENARIO_LABEL[sc], input.months, input.startingCash, input.startupCost, input.monthlySales, input.salesGrowthPct,
      input.monthlyFixedCosts, input.variableCostPct, results[sc].totalProfit, results[sc].endCash,
      results[sc].cashRunsOutMonth, results[sc].paybackMonth,
    ])),
  }];
}

function forecastPdf(pdf: Pdf, saved: ReturnType<typeof forecastRows>) {
  if (!saved.length) return;
  pdf.heading("Saved forecasts");
  for (const { f, input, results } of saved.slice(0, 10)) {
    pdf.subheading(f.title);
    pdf.paragraph(
      `${input.months} months · starting money ${rwf(input.startingCash)} · startup costs ${rwf(input.startupCost)} · first-month sales ${rwf(input.monthlySales)} (growing ${input.salesGrowthPct}% a month) · fixed costs ${rwf(input.monthlyFixedCosts)} a month · cost of sales ${input.variableCostPct}%`,
      { muted: true },
    );
    pdf.table(
      [{ header: "Case", width: 1.1 }, { header: "Total profit", width: 1.2, align: "right" }, { header: "Money at the end", width: 1.3, align: "right" }, { header: "Money runs out", width: 1.1, align: "right" }],
      SCENARIOS.map((sc) => [SCENARIO_LABEL[sc], rwf(results[sc].totalProfit), rwf(results[sc].endCash), results[sc].cashRunsOutMonth === null ? "No" : `Month ${results[sc].cashRunsOutMonth}`]),
    );
  }
  pdf.paragraph(`How the cases are made: ${SCENARIOS.map((sc) => `${SCENARIO_LABEL[sc]}: ${SCENARIO_RULES[sc].note.toLowerCase()}`).join("; ")}. These are estimates: check important numbers before you spend money.`, { muted: true });
}
