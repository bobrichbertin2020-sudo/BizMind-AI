import { NextResponse } from "next/server";
import { requireStaffRoute } from "@/lib/admin/auth";
import { roleLabel, type Permission } from "@/lib/admin/permissions";
import { buildXlsx, fileResponse, today, type XlsxSheet } from "@/lib/export/xlsx";
import type { AdminUserRow } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_ROWS = 20000;
// Downloading whole lists (emails, phones, payments) is for platform admins, not read-only support staff
const PERMISSION: Record<string, Permission> = {
  users: "users.manage",
  businesses: "businesses.manage",
  payments: "billing.manage",
  audit: "audit.view",
};

type Ctx = NonNullable<Awaited<ReturnType<typeof requireStaffRoute>>>;

/** Reads a table page by page (the API returns at most 1000 rows at a time). */
async function all<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += 1000) {
    const { data, error } = await fetchPage(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function names(ctx: Ctx, ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))] as string[];
  const map = new Map<string, string>();
  for (let i = 0; i < unique.length; i += 200) {
    const { data } = await ctx.supabase.from("profiles").select("id, full_name").in("id", unique.slice(i, i + 200));
    (data ?? []).forEach((p) => map.set(p.id, p.full_name || "Unnamed user"));
  }
  return map;
}

async function usersSheet(ctx: Ctx): Promise<XlsxSheet> {
  const rows: AdminUserRow[] = [];
  for (let offset = 0; offset < MAX_ROWS; offset += 200) {
    const { data, error } = await ctx.supabase.rpc("admin_list_users", { p_search: null, p_role: null, p_limit: 200, p_offset: offset });
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as AdminUserRow[]));
    if (!data || data.length < 200) break;
  }
  return {
    name: "Users",
    columns: [
      { header: "Name", width: 24 }, { header: "Email", width: 30 }, { header: "Phone", width: 16 }, { header: "Role", width: 18 },
      { header: "Country", width: 9 }, { header: "Businesses", kind: "number", width: 11 }, { header: "Onboarded", kind: "yesno", width: 11 },
      { header: "Suspended", kind: "yesno", width: 11 }, { header: "Suspension reason", width: 28 },
      { header: "Joined", kind: "datetime", width: 17 }, { header: "Last sign-in", kind: "datetime", width: 17 },
    ],
    rows: rows.map((u) => [
      u.full_name, u.email, u.phone, roleLabel(u.role), u.country_code, u.business_count, u.onboarding_completed,
      u.is_suspended, u.suspended_reason, u.created_at, u.last_sign_in_at,
    ]),
  };
}

async function businessesSheet(ctx: Ctx): Promise<XlsxSheet> {
  type Row = {
    name: string; status: string; owner_id: string; phone: string | null; email: string | null; employee_count: number | null;
    created_at: string; industries: { name: string } | null; cities: { name: string } | null;
  };
  const rows = await all<Row>((from, to) => ctx.supabase.from("businesses")
    .select("name, status, owner_id, phone, email, employee_count, created_at, industries(name), cities(name)")
    .order("created_at", { ascending: false }).range(from, to) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>);
  const owners = await names(ctx, rows.map((r) => r.owner_id));
  return {
    name: "Businesses",
    columns: [
      { header: "Business", width: 28 }, { header: "Status", width: 12 }, { header: "Owner", width: 22 }, { header: "Industry", width: 18 },
      { header: "City", width: 14 }, { header: "Phone", width: 16 }, { header: "Email", width: 26 }, { header: "Employees", kind: "number", width: 11 },
      { header: "Created", kind: "datetime", width: 17 },
    ],
    rows: rows.map((b) => [
      b.name, b.status, owners.get(b.owner_id) ?? b.owner_id, b.industries?.name, b.cities?.name, b.phone, b.email, b.employee_count, b.created_at,
    ]),
  };
}

async function paymentsSheet(ctx: Ctx): Promise<XlsxSheet> {
  type Row = {
    created_at: string; completed_at: string | null; user_id: string; amount: number; currency: string; status: string; provider: string;
    environment: string | null; phone_number: string | null; provider_reference: string | null; failure_reason: string | null;
  };
  const rows = await all<Row>((from, to) => ctx.supabase.from("payments")
    .select("created_at, completed_at, user_id, amount, currency, status, provider, environment, phone_number, provider_reference, failure_reason")
    .order("created_at", { ascending: false }).range(from, to) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>);
  const users = await names(ctx, rows.map((r) => r.user_id));
  return {
    name: "Payments",
    columns: [
      { header: "Started", kind: "datetime", width: 17 }, { header: "Completed", kind: "datetime", width: 17 }, { header: "User", width: 22 },
      { header: "Amount", kind: "money", width: 12 }, { header: "Currency", width: 9 }, { header: "Status", width: 12 }, { header: "Provider", width: 14 },
      { header: "Mode", width: 10 }, { header: "Phone", width: 15 }, { header: "Provider reference", width: 26 }, { header: "Failure reason", width: 30 },
    ],
    rows: rows.map((p) => [
      p.created_at, p.completed_at, users.get(p.user_id) ?? p.user_id, p.amount, p.currency, p.status, p.provider,
      p.environment, p.phone_number, p.provider_reference, p.failure_reason,
    ]),
  };
}

async function auditSheets(ctx: Ctx): Promise<XlsxSheet[]> {
  type A = { created_at: string; admin_id: string; action_type: string; target_type: string | null; target_id: string | null; details: unknown };
  type S = { created_at: string; user_id: string | null; action: string; resource_type: string; resource_id: string | null; metadata: unknown };
  const [admin, system] = await Promise.all([
    all<A>((from, to) => ctx.supabase.from("admin_actions").select("created_at, admin_id, action_type, target_type, target_id, details")
      .order("created_at", { ascending: false }).range(from, to) as unknown as PromiseLike<{ data: A[] | null; error: { message: string } | null }>),
    all<S>((from, to) => ctx.supabase.from("audit_logs").select("created_at, user_id, action, resource_type, resource_id, metadata")
      .order("created_at", { ascending: false }).range(from, to) as unknown as PromiseLike<{ data: S[] | null; error: { message: string } | null }>),
  ]);
  const who = await names(ctx, [...admin.map((a) => a.admin_id), ...system.map((s) => s.user_id)]);
  return [
    {
      name: "Admin actions",
      columns: [{ header: "When", kind: "datetime", width: 17 }, { header: "Admin", width: 22 }, { header: "Action", width: 24 },
        { header: "Target type", width: 16 }, { header: "Target ID", width: 38 }, { header: "Details", width: 60 }],
      rows: admin.map((a) => [a.created_at, who.get(a.admin_id) ?? a.admin_id, a.action_type, a.target_type, a.target_id, a.details]),
    },
    {
      name: "System log",
      columns: [{ header: "When", kind: "datetime", width: 17 }, { header: "User", width: 22 }, { header: "Action", width: 24 },
        { header: "Resource", width: 16 }, { header: "Resource ID", width: 38 }, { header: "Details", width: 60 }],
      rows: system.map((s) => [s.created_at, s.user_id ? who.get(s.user_id) ?? s.user_id : "System", s.action, s.resource_type, s.resource_id, s.metadata]),
    },
  ];
}

/** Admin → Download Excel: users, businesses, payments or the audit log (staff with the matching permission). */
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const permission = PERMISSION[kind];
  if (!permission) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const ctx = await requireStaffRoute(permission);
  if (!ctx) return NextResponse.json({ error: "Not allowed" }, { status: 403 });

  try {
    const sheets = kind === "users" ? [await usersSheet(ctx)]
      : kind === "businesses" ? [await businessesSheet(ctx)]
      : kind === "payments" ? [await paymentsSheet(ctx)]
      : await auditSheets(ctx);
    await ctx.supabase.from("admin_actions").insert({
      admin_id: ctx.user.id, action_type: "export.download", target_type: kind, target_id: null,
      details: { rows: sheets.reduce((n, s) => n + s.rows.length, 0) },
    });
    return fileResponse(await buildXlsx(sheets), `bizmind-${kind}-${today()}`, "xlsx");
  } catch (e) {
    console.error("[export/admin]", kind, (e as Error).message);
    return NextResponse.json({ error: "Could not create the file" }, { status: 500 });
  }
}
