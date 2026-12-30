import { Search } from "lucide-react";
import { requireStaffPage } from "@/lib/admin/auth";
import { EmptyRow, LinkTabs, PageHeader, Pager } from "@/components/admin/ui";
import { DownloadButton } from "@/components/shared/download-button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AdminAction, AuditLog } from "@/types/database";

export const metadata = { title: "Audit Log" };

const PAGE_SIZE = 50;

function fmt(ts: string) {
  return new Intl.DateTimeFormat("en-RW", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ts));
}

export default async function AdminAuditPage({ searchParams }: {
  searchParams: Promise<{ tab?: string; q?: string; page?: string }>;
}) {
  const { supabase } = await requireStaffPage("audit.view");
  const sp = await searchParams;
  const tab = sp.tab === "system" ? "system" : "admin";
  const q = sp.q ?? "";
  const page = Math.max(1, parseInt(sp.page ?? "1", 10) || 1);
  const from = (page - 1) * PAGE_SIZE;

  let adminRows: AdminAction[] = [];
  let systemRows: AuditLog[] = [];
  let total = 0;
  let loadError: string | null = null;

  if (tab === "admin") {
    let query = supabase.from("admin_actions").select("*", { count: "exact" })
      .order("created_at", { ascending: false }).range(from, from + PAGE_SIZE - 1);
    if (q) query = query.ilike("action_type", `%${q}%`);
    const { data, count, error } = await query;
    adminRows = (data ?? []) as AdminAction[];
    total = count ?? 0;
    loadError = error?.message ?? null;
  } else {
    let query = supabase.from("audit_logs").select("*", { count: "exact" })
      .order("created_at", { ascending: false }).range(from, from + PAGE_SIZE - 1);
    if (q) query = query.ilike("action", `%${q}%`);
    const { data, count, error } = await query;
    systemRows = (data ?? []) as AuditLog[];
    total = count ?? 0;
    loadError = error?.message ?? null;
  }

  const actorIds = [...new Set([...adminRows.map((a) => a.admin_id), ...systemRows.map((s) => s.user_id).filter(Boolean) as string[]])];
  const names = new Map<string, string>();
  if (actorIds.length) {
    const { data } = await supabase.from("profiles").select("id, full_name").in("id", actorIds);
    (data ?? []).forEach((p) => names.set(p.id, p.full_name || "Unnamed user"));
  }

  return (
    <div className="space-y-6 max-w-7xl">
      <PageHeader title="Audit Log" description="Who changed what, and when. Entries can't be edited or deleted from the app."
        actions={<DownloadButton href="/api/export/admin/audit" />} />

      <LinkTabs base="/admin/audit" current={tab} tabs={[
        { id: "admin", label: "Staff actions" },
        { id: "system", label: "System & user events" },
      ]} />

      <form className="flex gap-2 max-w-md" action="/admin/audit">
        <input type="hidden" name="tab" value={tab} />
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input name="q" defaultValue={q} placeholder="Filter by action, e.g. user.role" className="pl-9 h-9" />
        </div>
        <Button type="submit" size="sm" variant="secondary">Filter</Button>
      </form>

      {loadError && <p className="text-sm text-destructive">Couldn&apos;t load data: {loadError}</p>}

      <Card><CardContent className="p-0">
        <Table>
          <TableHeader><TableRow>
            <TableHead>When</TableHead><TableHead>Who</TableHead><TableHead>Action</TableHead>
            <TableHead>Target</TableHead><TableHead>Details</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {tab === "admin" && adminRows.length === 0 && <EmptyRow colSpan={5}>No staff actions recorded.</EmptyRow>}
            {tab === "system" && systemRows.length === 0 && <EmptyRow colSpan={5}>No events recorded.</EmptyRow>}
            {adminRows.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="text-sm whitespace-nowrap">{fmt(a.created_at)}</TableCell>
                <TableCell className="text-sm">{names.get(a.admin_id) ?? a.admin_id.slice(0, 8)}</TableCell>
                <TableCell className="font-mono text-xs">{a.action_type}</TableCell>
                <TableCell className="text-xs">
                  {a.target_type}<p className="font-mono text-muted-foreground">{a.target_id?.slice(0, 12)}</p>
                </TableCell>
                <TableCell className="font-mono text-[11px] text-muted-foreground max-w-[360px] break-all">
                  {JSON.stringify(a.details)}
                </TableCell>
              </TableRow>
            ))}
            {systemRows.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="text-sm whitespace-nowrap">{fmt(s.created_at)}</TableCell>
                <TableCell className="text-sm">{s.user_id ? names.get(s.user_id) ?? s.user_id.slice(0, 8) : "System"}</TableCell>
                <TableCell className="font-mono text-xs">{s.action}</TableCell>
                <TableCell className="text-xs">
                  {s.resource_type}<p className="font-mono text-muted-foreground">{s.resource_id?.slice(0, 12)}</p>
                </TableCell>
                <TableCell className="font-mono text-[11px] text-muted-foreground max-w-[360px] break-all">
                  {JSON.stringify(s.metadata)}{s.ip_address ? ` · ${s.ip_address}` : ""}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent></Card>

      <Pager base="/admin/audit" page={page} pageSize={PAGE_SIZE} total={total} params={{ tab, q: q || undefined }} />
    </div>
  );
}
