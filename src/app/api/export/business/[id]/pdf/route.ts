import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { byMonth, loadBusinessExport, STATUS_LABEL } from "@/lib/export/business-data";
import { Pdf, rwf } from "@/lib/export/pdf";
import { fileResponse, safeFileName } from "@/lib/export/xlsx";
import { formatDate } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPE: Record<string, string> = { INCOME: "Money in", EXPENSE: "Money out", TRANSFER: "Transfer" };

/** A business summary as a PDF: details, money totals, month by month, latest transactions, team. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });

  const data = await loadBusinessExport(supabase, id);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { business: b, transactions, employees, totals } = data;

  const pdf = new Pdf(b.name, [b.industries?.name, b.cities?.name || "Rwanda", "Business summary"].filter(Boolean).join(" · "));

  pdf.heading("Business details");
  pdf.paragraph(b.description);
  pdf.facts([
    ["Status", STATUS_LABEL[b.status] ?? b.status],
    ["Industry", b.industries?.name],
    ["Location", [b.address, b.cities?.name, b.cities?.district].filter(Boolean).join(", ") || null],
    ["Phone", b.phone],
    ["Email", b.email],
    ["Website", b.website],
    ["Started", b.founded_date ? formatDate(b.founded_date) : null],
    ["In BizMind since", formatDate(b.created_at)],
  ]);

  pdf.heading("Money");
  pdf.facts([
    ["Total money in", rwf(totals.income)],
    ["Total money out", rwf(totals.expenses)],
    ["Profit", rwf(totals.profit)],
    ["Transactions recorded", transactions.length],
  ]);
  const months = byMonth(transactions).slice(0, 12);
  if (months.length) {
    pdf.subheading("Month by month (last 12 months with records)");
    pdf.table(
      [{ header: "Month", width: 1 }, { header: "Money in", width: 1.3, align: "right" }, { header: "Money out", width: 1.3, align: "right" }, { header: "Profit", width: 1.3, align: "right" }],
      months.map((m) => [m.month, rwf(m.income), rwf(m.expenses), rwf(m.profit)]),
    );
  }
  if (transactions.length) {
    const latest = transactions.slice(0, 30);
    pdf.subheading(transactions.length > latest.length ? `Latest ${latest.length} transactions (all of them are in the Excel download)` : "Transactions");
    pdf.table(
      [{ header: "Date", width: 1 }, { header: "In / out", width: 0.9 }, { header: "Type", width: 1.2 }, { header: "Description", width: 2 }, { header: "Amount", width: 1.2, align: "right" }],
      latest.map((t) => [t.transaction_date, TYPE[t.type] ?? t.type, t.category ?? "", t.description || t.reference, rwf(t.amount)]),
    );
  } else {
    pdf.paragraph("No transactions recorded yet.", { muted: true });
  }

  pdf.heading("Team");
  if (employees.length) {
    pdf.facts([["People working here", totals.activeEmployees], ["Monthly pay (total)", rwf(totals.monthlyPayroll)]]);
    pdf.table(
      [{ header: "Name", width: 1.6 }, { header: "Job", width: 1.3 }, { header: "Monthly pay", width: 1.1, align: "right" }, { header: "Status", width: 0.8 }],
      employees.map((e) => [e.full_name, e.position || "Staff", e.salary != null ? rwf(e.salary) : "-", e.is_active ? "Works here" : "Left"]),
    );
  } else {
    pdf.paragraph("No employees added yet.", { muted: true });
  }

  const file = await pdf.finish(b.name);
  return fileResponse(file, `${safeFileName(b.name, "business")}-summary`, "pdf");
}
