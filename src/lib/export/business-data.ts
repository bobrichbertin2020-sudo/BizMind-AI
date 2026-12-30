import type { createClient } from "@/lib/supabase/server";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export type BusinessExport = {
  business: {
    id: string; name: string; description: string | null; status: string; phone: string | null; email: string | null;
    website: string | null; address: string | null; founded_date: string | null; created_at: string;
    industries: { name: string } | null; cities: { name: string; district: string | null } | null;
  };
  transactions: { transaction_date: string; type: string; amount: number; description: string | null; reference: string | null; created_at: string; category: string | null }[];
  employees: { full_name: string; position: string | null; phone: string | null; email: string | null; salary: number | null; hire_date: string | null; end_date: string | null; is_active: boolean }[];
  totals: { income: number; expenses: number; profit: number; activeEmployees: number; monthlyPayroll: number };
};

export const STATUS_LABEL: Record<string, string> = { ACTIVE: "Active", INACTIVE: "Archived", PENDING: "Waiting for approval", SUSPENDED: "Suspended" };

/** Everything needed for a business download. Row-level security decides who may read it. */
export async function loadBusinessExport(supabase: ServerClient, id: string): Promise<BusinessExport | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data: business } = await supabase.from("businesses")
    .select("id, name, description, status, phone, email, website, address, founded_date, created_at, industries(name), cities(name, district)")
    .eq("id", id).maybeSingle();
  if (!business) return null;

  const [{ data: tx }, { data: emp }] = await Promise.all([
    supabase.from("transactions").select("transaction_date, type, amount, description, reference, created_at, expense_categories(name)")
      .eq("business_id", id).order("transaction_date", { ascending: false }).order("created_at", { ascending: false }).limit(100000),
    supabase.from("employees").select("full_name, position, phone, email, salary, hire_date, end_date, is_active")
      .eq("business_id", id).order("is_active", { ascending: false }).order("full_name"),
  ]);
  type TxRow = Omit<BusinessExport["transactions"][number], "category"> & { expense_categories: { name: string } | null };
  const transactions = ((tx ?? []) as unknown as TxRow[]).map(({ expense_categories: c, ...t }) => ({ ...t, amount: Number(t.amount), category: c?.name ?? null }));
  const employees = ((emp ?? []) as BusinessExport["employees"]).map((e) => ({ ...e, salary: e.salary == null ? null : Number(e.salary) }));
  const income = transactions.filter((t) => t.type === "INCOME").reduce((s, t) => s + t.amount, 0);
  const expenses = transactions.filter((t) => t.type === "EXPENSE").reduce((s, t) => s + t.amount, 0);
  const active = employees.filter((e) => e.is_active);
  return {
    business: business as unknown as BusinessExport["business"],
    transactions,
    employees,
    totals: {
      income, expenses, profit: income - expenses,
      activeEmployees: active.length,
      monthlyPayroll: active.reduce((s, e) => s + (e.salary ?? 0), 0),
    },
  };
}

/** Income, expenses and profit per month (newest first), for the summary. */
export function byMonth(transactions: BusinessExport["transactions"]) {
  const m = new Map<string, { income: number; expenses: number }>();
  for (const t of transactions) {
    const key = t.transaction_date.slice(0, 7);
    const row = m.get(key) ?? { income: 0, expenses: 0 };
    if (t.type === "INCOME") row.income += t.amount;
    else if (t.type === "EXPENSE") row.expenses += t.amount;
    m.set(key, row);
  }
  return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([month, v]) => ({ month, ...v, profit: v.income - v.expenses }));
}
