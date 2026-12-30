import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { byMonth, loadBusinessExport, STATUS_LABEL } from "@/lib/export/business-data";
import { buildXlsx, fileResponse, safeFileName, today } from "@/lib/export/xlsx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPE: Record<string, string> = { INCOME: "Money in", EXPENSE: "Money out", TRANSFER: "Transfer" };

/** A business's data as Excel: Summary, Months, Transactions, Employees. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });

  const data = await loadBusinessExport(supabase, id);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { business: b, transactions, employees, totals } = data;

  const file = await buildXlsx([
    {
      name: "Summary",
      columns: [{ header: "Item", width: 28 }, { header: "Value", width: 40 }],
      rows: [
        ["Business", b.name],
        ["Status", STATUS_LABEL[b.status] ?? b.status],
        ["Industry", b.industries?.name],
        ["City", b.cities?.name],
        ["Total money in (RWF)", totals.income],
        ["Total money out (RWF)", totals.expenses],
        ["Profit (RWF)", totals.profit],
        ["Transactions", transactions.length],
        ["People working here", totals.activeEmployees],
        ["Monthly pay total (RWF)", totals.monthlyPayroll],
        ["Downloaded on", today()],
      ],
    },
    {
      name: "By month",
      columns: [{ header: "Month", width: 12 }, { header: "Money in (RWF)", kind: "money", width: 18 }, { header: "Money out (RWF)", kind: "money", width: 18 }, { header: "Profit (RWF)", kind: "money", width: 18 }],
      rows: byMonth(transactions).map((m) => [m.month, m.income, m.expenses, m.profit]),
    },
    {
      name: "Transactions",
      columns: [
        { header: "Date", kind: "date", width: 12 }, { header: "In / out", width: 12 }, { header: "Type", width: 20 }, { header: "Amount (RWF)", kind: "money", width: 16 },
        { header: "Description", width: 40 }, { header: "Reference", width: 20 },
      ],
      rows: transactions.map((t) => [t.transaction_date, TYPE[t.type] ?? t.type, t.category, t.amount, t.description, t.reference]),
    },
    {
      name: "Employees",
      columns: [
        { header: "Name", width: 26 }, { header: "Job", width: 18 }, { header: "Phone", width: 16 }, { header: "Email", width: 26 },
        { header: "Monthly pay (RWF)", kind: "money", width: 18 }, { header: "Started", kind: "date", width: 12 },
        { header: "Left on", kind: "date", width: 12 }, { header: "Works here", kind: "yesno", width: 12 },
      ],
      rows: employees.map((e) => [e.full_name, e.position, e.phone, e.email, e.salary, e.hire_date, e.end_date, e.is_active]),
    },
  ]);
  return fileResponse(file, `${safeFileName(b.name, "business")}-data-${today()}`, "xlsx");
}
