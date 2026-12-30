import Link from "next/link";
import { Search } from "lucide-react";
import { requireStaffPage } from "@/lib/admin/auth";
import { can } from "@/lib/admin/permissions";
import { setBusinessStatus } from "../actions";
import { ActionForm, NativeSelect, SubmitButton } from "@/components/admin/action-form";
import { EmptyRow, LinkTabs, PageHeader, Pager, StatusBadge } from "@/components/admin/ui";
import { DownloadButton } from "@/components/shared/download-button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { Business, BusinessStatus, Organization } from "@/types/database";

export const metadata = { title: "Businesses & Organizations" };

const PAGE_SIZE = 25;
const STATUSES: BusinessStatus[] = ["ACTIVE", "PENDING", "INACTIVE", "SUSPENDED"];

type BizRow = Business & {
  industries: { name: string } | null;
  cities: { name: string } | null;
};

export default async function AdminBusinessesPage({ searchParams }: {
  searchParams: Promise<{ tab?: string; q?: string; status?: string; page?: string }>;
}) {
  const { supabase, profile } = await requireStaffPage("businesses.view");
  const sp = await searchParams;
  const tab = sp.tab === "organizations" ? "organizations" : "businesses";
  const q = sp.q ?? "";
  const status = STATUSES.includes(sp.status as BusinessStatus) ? (sp.status as BusinessStatus) : null;
  const page = Math.max(1, parseInt(sp.page ?? "1", 10) || 1);
  const from = (page - 1) * PAGE_SIZE;
  const canManage = can(profile.role, "businesses.manage");

  let bizRows: BizRow[] = [];
  let orgRows: Organization[] = [];
  let total = 0;
  let loadError: string | null = null;

  if (tab === "businesses") {
    let query = supabase
      .from("businesses")
      .select("*, industries(name), cities(name)", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (status) query = query.eq("status", status);
    if (q) query = query.ilike("name", `%${q}%`);
    const { data, count, error } = await query;
    bizRows = (data ?? []) as unknown as BizRow[];
    total = count ?? 0;
    loadError = error?.message ?? null;
  } else {
    let query = supabase
      .from("organizations")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (q) query = query.ilike("name", `%${q}%`);
    const { data, count, error } = await query;
    orgRows = (data ?? []) as Organization[];
    total = count ?? 0;
    loadError = error?.message ?? null;
  }

  // Owner names (owner_id references auth.users, so it can't be embedded)
  const ownerIds = [...new Set([...bizRows.map((b) => b.owner_id), ...orgRows.map((o) => o.owner_id)])];
  const owners = new Map<string, string>();
  if (ownerIds.length) {
    const { data } = await supabase.from("profiles").select("id, full_name").in("id", ownerIds);
    (data ?? []).forEach((p) => owners.set(p.id, p.full_name || "Unnamed user"));
  }

  return (
    <div className="space-y-6 max-w-7xl">
      <PageHeader
        title="Businesses & Organizations"
        description="Every business and organization on the platform. Approve pending businesses or suspend ones that break the rules."
        actions={canManage ? <DownloadButton href="/api/export/admin/businesses" /> : undefined}
      />

      <LinkTabs base="/admin/businesses" current={tab} tabs={[
        { id: "businesses", label: "Businesses" },
        { id: "organizations", label: "Organizations" },
      ]} />

      <form className="flex flex-wrap gap-2" action="/admin/businesses">
        <input type="hidden" name="tab" value={tab} />
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input name="q" defaultValue={q} placeholder="Search by name" className="pl-9 h-9" />
        </div>
        {tab === "businesses" && (
          <NativeSelect name="status" defaultValue={status ?? ""}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </NativeSelect>
        )}
        <Button type="submit" size="sm" variant="secondary">Filter</Button>
      </form>

      {loadError && <p className="text-sm text-destructive">Couldn&apos;t load data: {loadError}</p>}

      <Card>
        <CardContent className="p-0">
          {tab === "businesses" ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Business</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Industry / City</TableHead>
                  <TableHead className="text-right">Employees</TableHead>
                  <TableHead className="text-right">Annual revenue</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bizRows.length === 0 && <EmptyRow colSpan={7}>No businesses found.</EmptyRow>}
                {bizRows.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell>
                      <p className="font-medium">{b.name}</p>
                      {b.email && <p className="text-xs text-muted-foreground">{b.email}</p>}
                    </TableCell>
                    <TableCell className="text-sm">
                      <Link className="hover:underline" href={`/admin/users?q=${encodeURIComponent(owners.get(b.owner_id) ?? "")}`}>
                        {owners.get(b.owner_id) ?? "—"}
                      </Link>
                    </TableCell>
                    <TableCell className="text-sm">
                      {b.industries?.name ?? "—"}
                      <p className="text-xs text-muted-foreground">{b.cities?.name ?? ""}</p>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{b.employee_count ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums text-sm">
                      {b.annual_revenue != null ? formatCurrency(Number(b.annual_revenue)) : "—"}
                    </TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{formatDate(b.created_at)}</TableCell>
                    <TableCell>
                      {canManage ? (
                        <ActionForm action={setBusinessStatus} className="flex items-center gap-1">
                          <input type="hidden" name="business_id" value={b.id} />
                          <NativeSelect name="status" defaultValue={b.status} className="h-8 text-xs">
                            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                          </NativeSelect>
                          <SubmitButton size="sm" variant="outline" className="h-8 px-2 text-xs">Save</SubmitButton>
                        </ActionForm>
                      ) : (
                        <StatusBadge status={b.status} />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Organization</TableHead>
                  <TableHead>Slug</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Country</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orgRows.length === 0 && <EmptyRow colSpan={5}>No organizations yet.</EmptyRow>}
                {orgRows.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell>
                      <p className="font-medium">{o.name}</p>
                      {o.website && <p className="text-xs text-muted-foreground">{o.website}</p>}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{o.slug}</TableCell>
                    <TableCell className="text-sm">{owners.get(o.owner_id) ?? "—"}</TableCell>
                    <TableCell className="text-sm">{o.country_code ?? "—"}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{formatDate(o.created_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Pager base="/admin/businesses" page={page} pageSize={PAGE_SIZE} total={total}
        params={{ tab, q: q || undefined, status: status ?? undefined }} />
    </div>
  );
}
