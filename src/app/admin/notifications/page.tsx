import { requireStaffPage } from "@/lib/admin/auth";
import { ALL_ROLES, roleLabel } from "@/lib/admin/permissions";
import { EmptyRow, PageHeader } from "@/components/admin/ui";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BroadcastForm } from "@/components/admin/broadcast-form";
import { formatDate } from "@/lib/utils";
import type { NotificationBroadcast } from "@/types/database";

export const metadata = { title: "Notifications" };

export default async function AdminNotificationsPage() {
  const { supabase } = await requireStaffPage("notifications.send");

  const [{ data: profiles }, { data: history }, { data: reads }] = await Promise.all([
    supabase.from("profiles").select("role").eq("is_suspended", false),
    supabase.from("notification_broadcasts").select("*").order("created_at", { ascending: false }).limit(50),
    supabase.rpc("broadcast_read_counts"),
  ]);

  const roleCounts = Object.fromEntries(ALL_ROLES.map((r) => [r, 0])) as Record<string, number>;
  for (const p of profiles ?? []) roleCounts[p.role] = (roleCounts[p.role] ?? 0) + 1;
  const total = profiles?.length ?? 0;

  const rows = (history ?? []) as NotificationBroadcast[];
  const readBy = new Map((reads ?? []).map((r) => [r.broadcast_id, Number(r.read_count)]));
  const emailedBy = new Map((reads ?? []).map((r) => [r.broadcast_id, Number(r.email_count)]));
  const senderIds = [...new Set(rows.map((r) => r.created_by).filter(Boolean))] as string[];
  const { data: senders } = senderIds.length
    ? await supabase.from("profiles").select("id, full_name").in("id", senderIds)
    : { data: [] };
  const senderName = new Map((senders ?? []).map((s) => [s.id, s.full_name ?? "Admin"]));
  const firstText = (v: unknown) => {
    const o = (v ?? {}) as Record<string, string>;
    return o.en || o.rw || o.fr || "";
  };
  const audienceText = (b: NotificationBroadcast) =>
    b.audience === "all" ? "Everyone" : b.audience === "role" ? roleLabel(b.audience_value ?? "") : "One user";

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader
        title="Notifications"
        description="Send a message to users. It appears under their bell, in their language when you write it in more than one."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">New message</CardTitle>
          <CardDescription>
            Write it in at least one language. Users see the version in their own language, or the one you wrote.
            Messages to many people skip users who turned off &quot;News from BizMind&quot;; a message to one user always arrives. Tick &quot;Also send by email&quot; to email it too.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <BroadcastForm total={total} roleCounts={roleCounts} roles={ALL_ROLES.map((r) => ({ value: r, label: roleLabel(r) }))} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Sent messages</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0 sm:p-6 sm:pt-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Sent</TableHead>
                <TableHead>Message</TableHead>
                <TableHead>To</TableHead>
                <TableHead className="text-right">Received</TableHead>
                <TableHead className="text-right">Read</TableHead>
                <TableHead className="text-right">Emailed</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && <EmptyRow colSpan={6}>No messages sent yet.</EmptyRow>}
              {rows.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="whitespace-nowrap text-sm">
                    {formatDate(b.created_at)}
                    <div className="text-xs text-muted-foreground">{senderName.get(b.created_by ?? "") ?? "Admin"}</div>
                  </TableCell>
                  <TableCell className="min-w-[14rem]">
                    <p className="font-medium">{firstText(b.title)}</p>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{firstText(b.body)}</p>
                  </TableCell>
                  <TableCell className="text-sm">{audienceText(b)}</TableCell>
                  <TableCell className="text-right text-sm">{b.recipients}</TableCell>
                  <TableCell className="text-right text-sm">
                    {readBy.get(b.id) ?? 0}
                    {b.recipients > 0 && <span className="text-xs text-muted-foreground"> ({Math.round(((readBy.get(b.id) ?? 0) / b.recipients) * 100)}%)</span>}
                  </TableCell>
                  <TableCell className="text-right text-sm">
                    {b.send_email ? emailedBy.get(b.id) ?? 0 : <span className="text-muted-foreground">—</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
