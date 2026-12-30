import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loadIdeaSections } from "@/lib/idea-workspace";
import { financeTotals, parseStoredContent, SECTION_META } from "@/lib/idea-sections";
import { Pdf, rwf } from "@/lib/export/pdf";
import { fileResponse, safeFileName } from "@/lib/export/xlsx";
import type { BusinessIdea } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KIND_LABEL: Record<string, string> = { startup: "Startup costs", monthly_cost: "Monthly costs", revenue: "Monthly revenue" };
const VERDICT: Record<string, string> = { go: "Go ahead", caution: "Go ahead with care", rethink: "Rethink the idea" };

/** The whole business plan of one idea as a PDF (owner only, through row-level security). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });

  const { data } = await supabase.from("business_ideas").select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const idea = data as BusinessIdea;
  const sections = await loadIdeaSections(supabase, idea.id);

  const pdf = new Pdf(idea.title, [idea.industry_name, idea.location || "Rwanda", "Business plan"].filter(Boolean).join(" · "));

  // ---- Overview ----
  pdf.heading("Overview");
  pdf.paragraph(idea.summary);
  pdf.facts([
    ["Industry", idea.industry_name],
    ["Location", idea.location || "Rwanda"],
    ["Budget / startup cost", idea.startup_cost_rwf != null ? rwf(idea.startup_cost_rwf) : null],
    ["Expected monthly revenue", idea.monthly_revenue_rwf != null ? rwf(idea.monthly_revenue_rwf) : null],
    ["Target customers", idea.target_customers],
    ["How it makes money", idea.revenue_model],
  ]);
  const steps = Array.isArray(idea.next_steps) ? (idea.next_steps as string[]) : [];
  const risks = Array.isArray(idea.risks) ? (idea.risks as string[]) : [];
  if (steps.length) { pdf.subheading("Next steps"); pdf.bullets(steps); }
  if (risks.length) { pdf.subheading("Risks"); pdf.bullets(risks); }

  // ---- Feasibility report first: it's the summary a reader wants ----
  const report = sections.report?.version ? parseStoredContent("report", sections.report.version.content) : null;
  if (report) {
    pdf.heading(SECTION_META.report.label);
    pdf.facts([["Verdict", VERDICT[report.verdict] ?? report.verdict], ["Score", `${report.score} / 10`]]);
    pdf.paragraph(report.summary);
    if (report.strengths.length) { pdf.subheading("Strengths"); pdf.bullets(report.strengths); }
    if (report.weaknesses.length) { pdf.subheading("Weaknesses"); pdf.bullets(report.weaknesses); }
    if (report.key_numbers.length) { pdf.subheading("Key numbers"); pdf.bullets(report.key_numbers); }
    if (report.recommendations.length) { pdf.subheading("Recommendations"); pdf.bullets(report.recommendations); }
  }

  // ---- Market research ----
  const market = sections.market?.version ? parseStoredContent("market", sections.market.version.content) : null;
  if (market) {
    pdf.heading(SECTION_META.market.label);
    pdf.paragraph(market.summary);
    if (market.customer_segments.length) {
      pdf.subheading("Customers");
      pdf.table([{ header: "Group", width: 1 }, { header: "Details", width: 2.5 }], market.customer_segments.map((c) => [c.name, c.description]));
    }
    if (market.demand) { pdf.subheading("Demand"); pdf.paragraph(market.demand); }
    if (market.competition.length) {
      pdf.subheading("Competition");
      pdf.table([{ header: "Competitor", width: 1 }, { header: "Notes", width: 2.5 }], market.competition.map((c) => [c.name, c.notes]));
    }
    if (market.pricing) { pdf.subheading("Pricing"); pdf.paragraph(market.pricing); }
    if (market.location_notes) { pdf.subheading("Location"); pdf.paragraph(market.location_notes); }
    if (market.opportunities.length) { pdf.subheading("Opportunities"); pdf.bullets(market.opportunities); }
    if (market.threats.length) { pdf.subheading("Threats"); pdf.bullets(market.threats); }
  }

  // ---- Business plan ----
  const plan = sections.plan?.version ? parseStoredContent("plan", sections.plan.version.content) : null;
  if (plan) {
    pdf.heading(SECTION_META.plan.label);
    if (plan.executive_summary) { pdf.subheading("Summary"); pdf.paragraph(plan.executive_summary); }
    if (plan.problem) { pdf.subheading("The problem"); pdf.paragraph(plan.problem); }
    if (plan.solution) { pdf.subheading("The solution"); pdf.paragraph(plan.solution); }
    if (plan.value_proposition) { pdf.subheading("Why customers will choose it"); pdf.paragraph(plan.value_proposition); }
    if (plan.marketing.length) { pdf.subheading("Marketing"); pdf.bullets(plan.marketing); }
    if (plan.operations.length) { pdf.subheading("Day-to-day operations"); pdf.bullets(plan.operations); }
    if (plan.team) { pdf.subheading("Team"); pdf.paragraph(plan.team); }
    if (plan.legal_steps.length) { pdf.subheading("Legal steps"); pdf.bullets(plan.legal_steps); }
    if (plan.milestones.length) {
      pdf.subheading("Milestones");
      pdf.table([{ header: "When", width: 1 }, { header: "What", width: 3 }], plan.milestones.map((m) => [m.when, m.what]));
    }
  }

  // ---- Money ----
  const fin = sections.finance;
  if (fin?.version) {
    const content = parseStoredContent("finance", fin.version.content);
    const t = financeTotals(fin.financeLines);
    pdf.heading(SECTION_META.finance.label);
    pdf.facts([
      ["Startup cost", rwf(t.startup)],
      ["Monthly costs", rwf(t.monthlyCosts)],
      ["Monthly revenue", rwf(t.monthlyRevenue)],
      ["Monthly profit", rwf(t.monthlyProfit)],
      ["Break-even", t.breakEvenMonths ? `about ${t.breakEvenMonths} month${t.breakEvenMonths === 1 ? "" : "s"}` : "not reached at these numbers"],
    ]);
    for (const kind of ["startup", "monthly_cost", "revenue"] as const) {
      const lines = fin.financeLines.filter((l) => l.kind === kind);
      if (!lines.length) continue;
      pdf.subheading(KIND_LABEL[kind]);
      pdf.table(
        [{ header: "Item", width: 3 }, { header: "Amount", width: 1.3, align: "right" }],
        lines.map((l) => [l.label, rwf(l.amount)]),
        ["Total", rwf(lines.reduce((s, l) => s + Number(l.amount), 0))],
      );
    }
    if (content.assumptions.length) { pdf.subheading("Assumptions"); pdf.bullets(content.assumptions); }
    pdf.paragraph(content.notes, { muted: true });
  }

  // ---- Inventory ----
  const inv = sections.inventory;
  if (inv?.version && inv.inventoryLines.length) {
    const content = parseStoredContent("inventory", inv.version.content);
    pdf.heading(SECTION_META.inventory.label);
    const total = inv.inventoryLines.reduce((s, l) => s + l.quantity * l.unit_cost, 0);
    pdf.table(
      [{ header: "Item", width: 2.2 }, { header: "Quantity", width: 1.1, align: "right" }, { header: "Unit cost", width: 1.3, align: "right" }, { header: "Total", width: 1.4, align: "right" }],
      inv.inventoryLines.map((l) => [l.name, `${l.quantity.toLocaleString("en-US")} ${l.unit ?? ""}`.trim(), rwf(l.unit_cost), rwf(l.quantity * l.unit_cost)]),
      ["Total", null, null, rwf(total)],
    );
    pdf.paragraph(content.notes, { muted: true });
  }

  if (!report && !market && !plan && !fin?.version && !inv?.version) {
    pdf.paragraph("The detailed parts (market research, plan, money, inventory and report) are not ready yet. Open the idea in BizMind to create them.", { muted: true });
  }
  pdf.paragraph("Figures are estimates made with BizMind AI. Check important numbers before you spend money.", { muted: true });

  const file = await pdf.finish(idea.title);
  return fileResponse(file, `${safeFileName(idea.title, "business-plan")}-business-plan`, "pdf");
}
