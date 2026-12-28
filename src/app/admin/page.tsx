import Link from "next/link";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { requireStaffPage } from "@/lib/admin/auth";
import { can } from "@/lib/admin/permissions";
import { PageHeader, StatCard } from "@/components/admin/ui";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { formatCurrency, formatNumber, formatRelativeTime } from "@/lib/utils";
import type { AdminAction } from "@/types/database";

export const metadata = { title: "Overview" };

type Stats = {
  users_total: number; users_new_30d: number; users_suspended: number; staff_total: number;
  businesses_total: number; businesses_active: number; businesses_pending: number;
  organizations_total: number;
  subscriptions_active: number; subscriptions_past_due: number;
  revenue_30d_rwf: number; revenue_total_rwf: number; payments_failed_30d: number; webhooks_unprocessed: number;
  sources_pending: number; sources_error: number; jobs_running: number; jobs_failed_7d: number;
  documents_pending: number; knowledge_chunks: number;
  ai_conversations_30d: number; ai_messages_30d: number; ai_avg_rating_30d: number | null;
  ai_proposals_pending: number;
  active_model: { version_name: string; model_id: string } | null;
};

export default async function AdminOverviewPage({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const { supabase, profile } = await requireStaffPage("overview.view");
  const { denied } = await searchParams;
  const role = profile.role;

  const [{ data: statsData, error: statsError }, { data: actionsData }] = await Promise.all([
    supabase.rpc("admin_platform_stats"),
    supabase.from("admin_actions").select("*").order("created_at", { ascending: false }).limit(10),
  ]);

  const s = (statsData ?? null) as Stats | null;
  const actions = (actionsData ?? []) as AdminAction[];
  const n = (v: number | null | undefined) => formatNumber(Number(v ?? 0));

  const attention: { label: string; href: string }[] = [];
  if (s) {
    if (can(role, "businesses.view") && s.businesses_pending > 0)
      attention.push({ label: `${s.businesses_pending} business(es) waiting for approval`, href: "/admin/businesses?status=PENDING" });
    if (can(role, "billing.view") && s.subscriptions_past_due > 0)
      attention.push({ label: `${s.subscriptions_past_due} subscription(s) past due`, href: "/admin/billing?tab=subscriptions" });
    if (can(role, "billing.view") && s.webhooks_unprocessed > 0)
      attention.push({ label: `${s.webhooks_unprocessed} payment webhook(s) not processed`, href: "/admin/billing?tab=webhooks" });
    if (can(role, "research.view") && s.sources_pending > 0)
      attention.push({ label: `${s.sources_pending} research source(s) to review`, href: "/admin/research?tab=sources" });
    if (can(role, "research.view") && s.documents_pending > 0)
      attention.push({ label: `${s.documents_pending} document(s) awaiting approval`, href: "/admin/research?tab=documents" });
    if (can(role, "research.view") && s.jobs_failed_7d > 0)
      attention.push({ label: `${s.jobs_failed_7d} research job(s) failed this week`, href: "/admin/research?tab=jobs" });
    if (can(role, "ai.view") && s.ai_proposals_pending > 0)
      attention.push({ label: `${s.ai_proposals_pending} AI update proposal(s) to review`, href: "/admin/ai?tab=proposals" });
  }

  return (
    <div className="space-y-6 max-w-6xl">
      <PageHeader title="Admin Overview" description="Health of the whole BizMind AI platform at a glance." />

      {denied && (
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" />
          <AlertDescription>Your role doesn&apos;t have access to that section.</AlertDescription>
        </Alert>
      )}

      {statsError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            Couldn&apos;t load platform stats: {statsError.message}. Has migration
            <code className="mx-1">010_admin_portal.sql</code> been run in Supabase?
          </AlertDescription>
        </Alert>
      )}

      {s && (
        <>
          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-muted-foreground">Users & businesses</h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <StatCard label="Users" value={n(s.users_total)} hint={`+${n(s.users_new_30d)} in 30 days`}
                href={can(role, "users.view") ? "/admin/users" : undefined} />
              <StatCard label="Suspended users" value={n(s.users_suspended)} tone={s.users_suspended ? "warning" : "default"} />
              <StatCard label="Businesses" value={n(s.businesses_total)} hint={`${n(s.businesses_active)} active`}
                href={can(role, "businesses.view") ? "/admin/businesses" : undefined} />
              <StatCard label="Organizations" value={n(s.organizations_total)} hint={`${n(s.staff_total)} staff accounts`} />
            </div>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-muted-foreground">Revenue</h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <StatCard label="Revenue (30 days)" value={formatCurrency(Number(s.revenue_30d_rwf))}
                href={can(role, "billing.view") ? "/admin/billing?tab=payments" : undefined} />
              <StatCard label="Revenue (all time)" value={formatCurrency(Number(s.revenue_total_rwf))} />
              <StatCard label="Active subscriptions" value={n(s.subscriptions_active)} hint="Active + trial" />
              <StatCard label="Failed payments (30d)" value={n(s.payments_failed_30d)} tone={s.payments_failed_30d ? "danger" : "default"} />
            </div>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-muted-foreground">Research & AI</h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <StatCard label="Knowledge chunks" value={n(s.knowledge_chunks)} hint={`${n(s.jobs_running)} jobs queued/running`}
                href={can(role, "research.view") ? "/admin/research" : undefined} />
              <StatCard label="Source errors" value={n(s.sources_error)} tone={s.sources_error ? "danger" : "default"} />
              <StatCard label="AI conversations (30d)" value={n(s.ai_conversations_30d)} hint={`${n(s.ai_messages_30d)} messages`} />
              <StatCard
                label="Active model"
                value={<span className="text-base">{s.active_model?.model_id ?? "None"}</span>}
                hint={s.ai_avg_rating_30d ? `Avg rating ${s.ai_avg_rating_30d}/5` : s.active_model?.version_name}
                href={can(role, "ai.view") ? "/admin/ai" : undefined}
              />
            </div>
          </section>
        </>
      )}

      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Needs attention</CardTitle>
            <CardDescription>Items waiting on staff in the areas your role covers.</CardDescription>
          </CardHeader>
          <CardContent>
            {attention.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing waiting. 🎉</p>
            ) : (
              <ul className="space-y-2">
                {attention.map((a) => (
                  <li key={a.href}>
                    <Link href={a.href} className="flex items-center gap-2 text-sm hover:underline">
                      <AlertTriangle className="h-4 w-4 text-yellow-600 shrink-0" />
                      {a.label}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent admin activity</CardTitle>
            <CardDescription>
              {can(role, "audit.view") ? "Latest actions by all staff." : "Your latest actions."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {actions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No admin actions yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {actions.map((a) => (
                  <li key={a.id} className="flex justify-between gap-3">
                    <span className="font-mono text-xs truncate">{a.action_type}</span>
                    <span className="text-xs text-muted-foreground shrink-0">{formatRelativeTime(a.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
            {can(role, "audit.view") && (
              <Link href="/admin/audit" className="text-xs underline text-muted-foreground mt-1 inline-block py-2.5">
                Open audit log
              </Link>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
