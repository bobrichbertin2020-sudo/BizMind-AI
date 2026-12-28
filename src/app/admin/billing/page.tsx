import { requireStaffPage } from "@/lib/admin/auth";
import { can } from "@/lib/admin/permissions";
import { savePlan, setPaymentStatus, updateSubscription } from "../actions";
import { ActionForm, NativeSelect, SubmitButton } from "@/components/admin/action-form";
import { EmptyRow, LinkTabs, PageHeader, Pager, StatusBadge } from "@/components/admin/ui";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency, formatDate, formatRelativeTime, truncate } from "@/lib/utils";
import type {
  Payment, PaymentStatus, PaymentWebhookEvent, Subscription, SubscriptionPlan, SubscriptionStatus,
} from "@/types/database";

export const metadata = { title: "Billing & Plans" };

const PAGE_SIZE = 25;
const SUB_STATUSES: SubscriptionStatus[] = ["ACTIVE", "TRIAL", "PAST_DUE", "INACTIVE", "CANCELLED"];
const PAY_STATUSES: PaymentStatus[] = ["PENDING", "COMPLETED", "FAILED", "REFUNDED", "CANCELLED"];

type SubRow = Subscription & { subscription_plans: { name: string; price_rwf: number } | null };

export default async function AdminBillingPage({ searchParams }: {
  searchParams: Promise<{ tab?: string; status?: string; page?: string }>;
}) {
  const { supabase, profile } = await requireStaffPage("billing.view");
  const sp = await searchParams;
  const canManage = can(profile.role, "billing.manage");
  const tabs = [
    { id: "subscriptions", label: "Subscriptions" },
    { id: "payments", label: "Payments" },
    { id: "plans", label: "Plans" },
    ...(canManage ? [{ id: "webhooks", label: "Webhook events" }] : []),
  ];
  const tab = tabs.some((t) => t.id === sp.tab) ? sp.tab! : "subscriptions";
  const page = Math.max(1, parseInt(sp.page ?? "1", 10) || 1);
  const from = (page - 1) * PAGE_SIZE;

  let subs: SubRow[] = [];
  let payments: Payment[] = [];
  let plans: SubscriptionPlan[] = [];
  let webhooks: PaymentWebhookEvent[] = [];
  let total = 0;
  let loadError: string | null = null;

  if (tab === "subscriptions") {
    let query = supabase.from("subscriptions")
      .select("*, subscription_plans(name, price_rwf)", { count: "exact" })
      .order("created_at", { ascending: false }).range(from, from + PAGE_SIZE - 1);
    if (SUB_STATUSES.includes(sp.status as SubscriptionStatus)) query = query.eq("status", sp.status as SubscriptionStatus);
    const { data, count, error } = await query;
    subs = (data ?? []) as unknown as SubRow[];
    total = count ?? 0;
    loadError = error?.message ?? null;
  } else if (tab === "payments") {
    let query = supabase.from("payments").select("*", { count: "exact" })
      .order("created_at", { ascending: false }).range(from, from + PAGE_SIZE - 1);
    if (PAY_STATUSES.includes(sp.status as PaymentStatus)) query = query.eq("status", sp.status as PaymentStatus);
    const { data, count, error } = await query;
    payments = (data ?? []) as Payment[];
    total = count ?? 0;
    loadError = error?.message ?? null;
  } else if (tab === "plans") {
    const { data, error } = await supabase.from("subscription_plans").select("*").order("sort_order");
    plans = (data ?? []) as SubscriptionPlan[];
    loadError = error?.message ?? null;
  } else {
    const { data, count, error } = await supabase.from("payment_webhook_events").select("*", { count: "exact" })
      .order("created_at", { ascending: false }).range(from, from + PAGE_SIZE - 1);
    webhooks = (data ?? []) as PaymentWebhookEvent[];
    total = count ?? 0;
    loadError = error?.message ?? null;
  }

  const userIds = [...new Set([...subs.map((s) => s.user_id), ...payments.map((p) => p.user_id)])];
  const names = new Map<string, string>();
  if (userIds.length) {
    const { data } = await supabase.from("profiles").select("id, full_name").in("id", userIds);
    (data ?? []).forEach((p) => names.set(p.id, p.full_name || "Unnamed user"));
  }

  const statusList = tab === "subscriptions" ? SUB_STATUSES : tab === "payments" ? PAY_STATUSES : null;

  return (
    <div className="space-y-6 max-w-7xl">
      <PageHeader
        title="Billing & Plans"
        description={canManage
          ? "Subscriptions, mobile-money payments, plan pricing (RWF) and payment-provider webhooks."
          : "Look up subscriptions and payments to help users (read-only)."}
      />

      <LinkTabs base="/admin/billing" current={tab} tabs={tabs} />

      {statusList && (
        <form className="flex gap-2" action="/admin/billing">
          <input type="hidden" name="tab" value={tab} />
          <NativeSelect name="status" defaultValue={sp.status ?? ""}>
            <option value="">All statuses</option>
            {statusList.map((s) => <option key={s} value={s}>{s}</option>)}
          </NativeSelect>
          <SubmitButton size="sm" variant="secondary">Filter</SubmitButton>
        </form>
      )}

      {loadError && <p className="text-sm text-destructive">Couldn&apos;t load data: {loadError}</p>}

      {tab === "subscriptions" && (
        <Card><CardContent className="p-0">
          <Table>
            <TableHeader><TableRow>
              <TableHead>User</TableHead><TableHead>Plan</TableHead><TableHead>Started</TableHead>
              <TableHead>Expires</TableHead><TableHead>Status</TableHead>
              {canManage && <TableHead className="text-right">Change</TableHead>}
            </TableRow></TableHeader>
            <TableBody>
              {subs.length === 0 && <EmptyRow colSpan={canManage ? 6 : 5}>No subscriptions.</EmptyRow>}
              {subs.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="text-sm">{names.get(s.user_id) ?? s.user_id.slice(0, 8)}</TableCell>
                  <TableCell className="text-sm">
                    {s.subscription_plans?.name ?? "—"}
                    {s.subscription_plans && <p className="text-xs text-muted-foreground">{formatCurrency(Number(s.subscription_plans.price_rwf))}</p>}
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap">{formatDate(s.started_at)}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap">{s.expires_at ? formatDate(s.expires_at) : "—"}</TableCell>
                  <TableCell><StatusBadge status={s.status} /></TableCell>
                  {canManage && (
                    <TableCell className="text-right">
                      <ActionForm action={updateSubscription} className="flex items-center justify-end gap-1"
                        confirm="Update this subscription?">
                        <input type="hidden" name="subscription_id" value={s.id} />
                        <NativeSelect name="status" defaultValue={s.status} className="h-8 text-xs">
                          {SUB_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                        </NativeSelect>
                        <Input type="date" name="expires_at" className="h-8 w-[140px] text-xs"
                          defaultValue={s.expires_at ? s.expires_at.slice(0, 10) : ""} />
                        <SubmitButton size="sm" variant="outline" className="h-8 px-2 text-xs">Save</SubmitButton>
                      </ActionForm>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}

      {tab === "payments" && (
        <Card><CardContent className="p-0">
          <Table>
            <TableHeader><TableRow>
              <TableHead>User</TableHead><TableHead className="text-right">Amount</TableHead>
              <TableHead>Provider</TableHead><TableHead>Reference</TableHead><TableHead>Date</TableHead>
              <TableHead>Status</TableHead>
              {canManage && <TableHead className="text-right">Reconcile</TableHead>}
            </TableRow></TableHeader>
            <TableBody>
              {payments.length === 0 && <EmptyRow colSpan={canManage ? 7 : 6}>No payments.</EmptyRow>}
              {payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="text-sm">
                    {names.get(p.user_id) ?? p.user_id.slice(0, 8)}
                    {p.phone_number && <p className="text-xs text-muted-foreground">{p.phone_number}</p>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-sm">{formatCurrency(Number(p.amount), p.currency)}</TableCell>
                  <TableCell className="text-sm">{p.provider}</TableCell>
                  <TableCell className="font-mono text-xs">{p.provider_reference ?? "—"}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap">{formatDate(p.created_at)}</TableCell>
                  <TableCell><StatusBadge status={p.status} /></TableCell>
                  {canManage && (
                    <TableCell className="text-right">
                      <ActionForm action={setPaymentStatus} className="flex items-center justify-end gap-1"
                        promptReason="Note for the audit log (e.g. MoMo transaction ID checked)">
                        <input type="hidden" name="payment_id" value={p.id} />
                        <NativeSelect name="status" defaultValue={p.status} className="h-8 text-xs">
                          {PAY_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                        </NativeSelect>
                        <SubmitButton size="sm" variant="outline" className="h-8 px-2 text-xs">Save</SubmitButton>
                      </ActionForm>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}

      {tab === "plans" && (
        <div className="grid lg:grid-cols-2 gap-4">
          {[...plans, ...(canManage ? [null] : [])].map((plan) => (
            <Card key={plan?.id ?? "new"} className={plan ? "" : "border-dashed"}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{plan ? plan.name : "New plan"}</CardTitle>
                  {plan && <StatusBadge status={plan.is_active ? "ACTIVE" : "INACTIVE"} />}
                </div>
                {plan && <CardDescription className="font-mono text-xs">{plan.slug}</CardDescription>}
              </CardHeader>
              <CardContent>
                {canManage ? (
                  <ActionForm action={savePlan} className="space-y-3">
                    {plan && <input type="hidden" name="plan_id" value={plan.id} />}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1"><Label className="text-xs">Name</Label>
                        <Input name="name" defaultValue={plan?.name} required className="h-9" /></div>
                      <div className="space-y-1"><Label className="text-xs">Slug {plan && "(fixed)"}</Label>
                        <Input name="slug" defaultValue={plan?.slug} disabled={!!plan} placeholder="auto from name" className="h-9" /></div>
                      <div className="space-y-1"><Label className="text-xs">Price (RWF)</Label>
                        <Input name="price_rwf" type="number" min="0" step="1" defaultValue={plan?.price_rwf ?? 0} className="h-9" /></div>
                      <div className="space-y-1"><Label className="text-xs">Interval</Label>
                        <NativeSelect name="interval" defaultValue={plan?.interval ?? "monthly"} className="w-full">
                          <option value="monthly">Monthly</option><option value="yearly">Yearly</option><option value="one_time">One-time</option>
                        </NativeSelect></div>
                      <div className="space-y-1"><Label className="text-xs">Sort order</Label>
                        <Input name="sort_order" type="number" defaultValue={plan?.sort_order ?? 999} className="h-9" /></div>
                      <label className="flex items-center gap-2 text-sm pt-6">
                        <input type="checkbox" name="is_active" defaultChecked={plan?.is_active ?? true} /> Visible to users
                      </label>
                    </div>
                    <div className="space-y-1"><Label className="text-xs">Description</Label>
                      <Input name="description" defaultValue={plan?.description ?? ""} className="h-9" /></div>
                    <div className="space-y-1"><Label className="text-xs">Features (one per line)</Label>
                      <Textarea name="features" rows={4}
                        defaultValue={Array.isArray(plan?.features) ? (plan!.features as string[]).join("\n") : ""} /></div>
                    <div className="space-y-1"><Label className="text-xs">Limits (JSON)</Label>
                      <Textarea name="limits" rows={3} className="font-mono text-xs"
                        defaultValue={plan ? JSON.stringify(plan.limits, null, 2) : '{\n  "businesses": 1,\n  "ai_messages_per_day": 10,\n  "business_ideas_total": 3\n}'} /></div>
                    <div className="flex gap-2">
                      <Button type="reset" size="sm" variant="outline">{plan ? "Cancel changes" : "Clear"}</Button>
                      <SubmitButton size="sm">{plan ? "Save plan" : "Create plan"}</SubmitButton>
                    </div>
                  </ActionForm>
                ) : plan && (
                  <div className="text-sm space-y-1">
                    <p className="font-semibold">{formatCurrency(Number(plan.price_rwf))} / {plan.interval}</p>
                    <p className="text-muted-foreground">{plan.description}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {tab === "webhooks" && (
        <Card><CardContent className="p-0">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Received</TableHead><TableHead>Provider</TableHead><TableHead>Event</TableHead>
              <TableHead>Event ID</TableHead><TableHead>Processed</TableHead><TableHead>Error</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {webhooks.length === 0 && <EmptyRow colSpan={6}>No webhook events received yet.</EmptyRow>}
              {webhooks.map((w) => (
                <TableRow key={w.id}>
                  <TableCell className="text-sm whitespace-nowrap">{formatRelativeTime(w.created_at)}</TableCell>
                  <TableCell className="text-sm">{w.provider}</TableCell>
                  <TableCell className="font-mono text-xs">{w.event_type}</TableCell>
                  <TableCell className="font-mono text-xs">{truncate(w.event_id, 24)}</TableCell>
                  <TableCell><StatusBadge status={w.processed ? "COMPLETED" : "PENDING"} /></TableCell>
                  <TableCell className="text-xs text-destructive max-w-[260px]">{w.error ? truncate(w.error, 120) : ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}

      {tab !== "plans" && (
        <Pager base="/admin/billing" page={page} pageSize={PAGE_SIZE} total={total}
          params={{ tab, status: sp.status }} />
      )}
    </div>
  );
}
