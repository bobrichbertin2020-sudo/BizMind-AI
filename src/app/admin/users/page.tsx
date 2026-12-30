import { Search } from "lucide-react";
import { requireStaffPage } from "@/lib/admin/auth";
import { ALL_ROLES, can, isStaffRole, roleLabel } from "@/lib/admin/permissions";
import { DeleteUserButton } from "@/components/admin/record-actions";
import { DownloadButton } from "@/components/shared/download-button";
import { updateUserRole, setUserSuspended } from "../actions";
import { ActionForm, NativeSelect, SubmitButton } from "@/components/admin/action-form";
import { EmptyRow, PageHeader, Pager, StatusBadge } from "@/components/admin/ui";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatRelativeTime } from "@/lib/utils";
import type { AdminUserRow, UserRole } from "@/types/database";

export const metadata = { title: "Users & Roles" };

const PAGE_SIZE = 25;

export default async function AdminUsersPage({ searchParams }: {
  searchParams: Promise<{ q?: string; role?: string; page?: string }>;
}) {
  const { supabase, profile, user } = await requireStaffPage("users.view");
  const { q = "", role = "", page: pageRaw = "1" } = await searchParams;
  const page = Math.max(1, parseInt(pageRaw, 10) || 1);
  const roleFilter = (ALL_ROLES as string[]).includes(role) ? (role as UserRole) : null;
  const canManage = can(profile.role, "users.manage");

  const { data, error } = await supabase.rpc("admin_list_users", {
    p_search: q || null,
    p_role: roleFilter,
    p_limit: PAGE_SIZE,
    p_offset: (page - 1) * PAGE_SIZE,
  });
  const rows = (data ?? []) as AdminUserRow[];
  const total = Number(rows[0]?.total_count ?? 0);

  type Row = (typeof rows)[number];
  // Shared by the phone cards and the table
  const roleControl = (u: Row) =>
    canManage && u.id !== user.id ? (
      <ActionForm action={updateUserRole} className="flex items-center gap-1" confirm={`Change role for ${u.email}?`}>
        <input type="hidden" name="user_id" value={u.id} />
        <NativeSelect name="role" defaultValue={u.role} className="h-10 md:h-8 text-xs">
          {ALL_ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
        </NativeSelect>
        <SubmitButton size="sm" variant="outline" className="h-10 md:h-8 px-2 text-xs">Save</SubmitButton>
      </ActionForm>
    ) : (
      <span className="text-sm">{roleLabel(u.role)}</span>
    );
  const statusBadge = (u: Row) =>
    u.is_suspended ? (
      <div>
        <StatusBadge status="SUSPENDED" />
        {u.suspended_reason && <p className="text-xs text-muted-foreground mt-1 max-w-[180px]">{u.suspended_reason}</p>}
      </div>
    ) : u.onboarding_completed ? (
      <StatusBadge status="ACTIVE" />
    ) : (
      <Badge variant="outline" className="text-[11px]">Onboarding</Badge>
    );
  const deleteControl = (u: Row) =>
    u.id !== user.id && !isStaffRole(u.role) && u.email && (
      <DeleteUserButton id={u.id} email={u.email} name={u.full_name} businessCount={u.business_count} />
    );
  const suspendControl = (u: Row) =>
    u.id !== user.id && (
      <ActionForm
        action={setUserSuspended}
        promptReason={u.is_suspended ? undefined : `Reason for suspending ${u.email}?`}
        confirm={u.is_suspended ? `Reactivate ${u.email}?` : undefined}
      >
        <input type="hidden" name="user_id" value={u.id} />
        <input type="hidden" name="suspend" value={String(!u.is_suspended)} />
        <SubmitButton size="sm" variant={u.is_suspended ? "outline" : "destructive"} className="h-10 md:h-8 text-xs">
          {u.is_suspended ? "Reactivate" : "Suspend"}
        </SubmitButton>
      </ActionForm>
    );

  return (
    <div className="space-y-6 max-w-7xl">
      <PageHeader
        title="Users & Roles"
        description={canManage
          ? "Search accounts, assign staff roles and suspend abusive users."
          : "Look up accounts to help users (read-only for support agents)."}
        actions={canManage ? <DownloadButton href="/api/export/admin/users" /> : undefined}
      />

      <form className="flex flex-wrap gap-2" action="/admin/users">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input name="q" defaultValue={q} placeholder="Name, email or phone" className="pl-9 h-9" />
        </div>
        <NativeSelect name="role" defaultValue={roleFilter ?? ""}>
          <option value="">All roles</option>
          {ALL_ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
        </NativeSelect>
        <Button type="submit" size="sm" variant="secondary">Filter</Button>
      </form>

      {error && <p className="text-sm text-destructive">Couldn&apos;t load users: {error.message}</p>}

      {/* Phones: one card per user */}
      <div className="space-y-3 md:hidden">
        {rows.length === 0 && <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">No users match.</CardContent></Card>}
        {rows.map((u) => (
          <Card key={u.id}>
            <CardContent className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{u.full_name || "—"} {u.id === user.id && <Badge variant="outline" className="ml-1 text-[10px]">you</Badge>}</p>
                  <p className="text-xs text-muted-foreground break-all">{u.email}</p>
                  {u.phone && <p className="text-xs text-muted-foreground">{u.phone}</p>}
                </div>
                <div className="shrink-0">{statusBadge(u)}</div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>Joined {formatDate(u.created_at)} · {u.business_count} business{u.business_count === 1 ? "" : "es"}</span>
                <span>Last sign-in: {u.last_sign_in_at ? formatRelativeTime(u.last_sign_in_at) : "never"}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {roleControl(u)}
                {canManage && suspendControl(u)}
                {canManage && deleteControl(u)}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Tablets and up: full table */}
      <Card className="hidden md:block">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Businesses</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead>Last sign-in</TableHead>
                {canManage && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && <EmptyRow colSpan={canManage ? 7 : 6}>No users match.</EmptyRow>}
              {rows.map((u) => {
                const isSelf = u.id === user.id;
                return (
                  <TableRow key={u.id}>
                    <TableCell>
                      <p className="font-medium">{u.full_name || "—"} {isSelf && <Badge variant="outline" className="ml-1 text-[10px]">you</Badge>}</p>
                      <p className="text-xs text-muted-foreground">{u.email}</p>
                      {u.phone && <p className="text-xs text-muted-foreground">{u.phone}</p>}
                    </TableCell>
                    <TableCell>
                      {roleControl(u)}
                    </TableCell>
                    <TableCell>
                      {statusBadge(u)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{u.business_count}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{formatDate(u.created_at)}</TableCell>
                    <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                      {u.last_sign_in_at ? formatRelativeTime(u.last_sign_in_at) : "Never"}
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          {suspendControl(u)}
                          {deleteControl(u)}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Pager base="/admin/users" page={page} pageSize={PAGE_SIZE} total={total}
        params={{ q: q || undefined, role: roleFilter ?? undefined }} />
    </div>
  );
}
