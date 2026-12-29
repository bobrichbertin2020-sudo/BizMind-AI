import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { AlertTriangle, Check, CreditCard, Receipt } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { formatCurrency, formatDate } from "@/lib/utils";
import { getPlanUsage } from "@/lib/billing/limits";
import { PlanUsageCard } from "@/components/billing/plan-usage";
import { SubscribeButton, type CheckoutProvider } from "@/components/billing/checkout-dialog";
import { maskPhone } from "@/lib/payments/phone";
import { isBillingEnabled } from "@/lib/billing/switch";

export const metadata = { title: "Subscription" };

const PROVIDER_LABEL: Record<string, string> = { MTN_MOMO: "MTN MoMo", AIRTEL_MONEY: "Airtel Money", TEST: "Test" };
const STATUS_LABEL: Record<string, { text: string; variant: "success" | "secondary" | "destructive" | "warning" }> = {
  COMPLETED: { text: "Paid", variant: "success" },
  PENDING: { text: "Waiting", variant: "warning" },
  FAILED: { text: "Failed", variant: "destructive" },
  CANCELLED: { text: "Cancelled", variant: "secondary" },
  REFUNDED: { text: "Refunded", variant: "secondary" },
};

export default async function SubscriptionPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");
  // Free mode (Admin → Billing): there are no plans to show
  if (!(await isBillingEnabled(supabase))) redirect("/dashboard");

  const [plansResult, planUsage, providersResult, profileResult, paymentsResult, invoicesResult] = await Promise.all([
    supabase.from("subscription_plans").select("*").eq("is_active", true).order("sort_order"),
    getPlanUsage(supabase),
    supabase.rpc("available_payment_providers"),
    supabase.from("profiles").select("phone").eq("id", user.id).single(),
    supabase.from("payments").select("id, amount, currency, provider, phone_number, status, failure_reason, created_at, metadata")
      .eq("user_id", user.id).order("created_at", { ascending: false }).limit(10),
    supabase.from("invoices").select("payment_id, invoice_number").eq("user_id", user.id),
  ]);

  type PlanRow = { id: string; name: string; slug: string; description: string | null; price_rwf: number; features: unknown; interval: string };
  const plans = (plansResult.data || []) as PlanRow[];
  const providers = (providersResult.data ?? []) as CheckoutProvider[];
  const phone = profileResult.data?.phone ?? null;
  const payments = paymentsResult.data ?? [];
  const invoiceFor = new Map((invoicesResult.data ?? []).map((i) => [i.payment_id, i.invoice_number]));

  const currentSlug = planUsage?.planSlug ?? "free";
  const currentPlan = plans.find((p) => p.slug === currentSlug);
  const expiresAt = planUsage?.expiresAt ? new Date(planUsage.expiresAt) : null;
  const daysLeft = planUsage?.daysLeft ?? null;
  const inGrace = !!planUsage?.inGrace;
  const graceEnds = expiresAt ? new Date(expiresAt.getTime() + 3 * 86400_000) : null;
  const paid = currentSlug !== "free" && !!expiresAt;
  const renewSoon = paid && (inGrace || (daysLeft !== null && daysLeft <= 7));

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Subscription</h1>
        <p className="text-muted-foreground text-sm mt-1">Manage your plan and pay with MTN MoMo or Airtel Money.</p>
      </div>

      {paid && inGrace && graceEnds && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            Your {currentPlan?.name} plan ended on {formatDate(expiresAt!.toISOString())}. Renew before {formatDate(graceEnds.toISOString())} to keep
            your limits; after that your account moves to Free. Your saved data is kept either way.
          </AlertDescription>
        </Alert>
      )}

      {/* Current plan */}
      {paid && currentPlan && (
        <Card className="border-brand-200 bg-brand-50/50 dark:bg-brand-950/20">
          <CardHeader>
            <div className="flex flex-wrap items-center gap-3">
              <CreditCard className="h-5 w-5 text-brand-600" />
              <div className="min-w-0">
                <CardTitle className="text-sm">Current plan: {currentPlan.name}</CardTitle>
                <CardDescription>
                  {inGrace ? "Ended" : "Paid until"} {formatDate(expiresAt!.toISOString())}
                  {!inGrace && daysLeft !== null && ` · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left`}
                </CardDescription>
              </div>
              <Badge variant={inGrace ? "destructive" : "success"} className="ml-auto">{inGrace ? "Renew now" : "Active"}</Badge>
              {renewSoon && (
                <div className="w-full sm:w-44">
                  <SubscribeButton label={`Renew ${currentPlan.name}`} renewing defaultPhone={phone} providers={providers}
                    plan={{ id: currentPlan.id, name: currentPlan.name, price: Number(currentPlan.price_rwf), interval: currentPlan.interval }} />
                </div>
              )}
            </div>
          </CardHeader>
        </Card>
      )}

      {planUsage && <PlanUsageCard plan={planUsage} showUpgradeLink={false} />}

      {/* Plans grid */}
      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
        {plans.map((plan) => {
          const isCurrentPlan = plan.slug === currentSlug;
          const features = Array.isArray(plan.features) ? plan.features as string[] : [];
          const price = Number(plan.price_rwf);
          return (
            <Card key={plan.id} className={isCurrentPlan ? "border-brand-500 shadow-sm" : ""}>
              <CardHeader className="pb-3">
                {isCurrentPlan && (
                  <Badge className="w-fit mb-2 bg-brand-600 text-white text-xs">Current Plan</Badge>
                )}
                <CardTitle className="text-base">{plan.name}</CardTitle>
                <CardDescription className="text-xs">{plan.description}</CardDescription>
                <div className="pt-1">
                  <span className="text-2xl font-bold">{formatCurrency(price)}</span>
                  <span className="text-muted-foreground text-sm">/{plan.interval === "yearly" ? "year" : "month"}</span>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <ul className="space-y-1.5">
                  {features.map((f: string) => (
                    <li key={f} className="flex items-start gap-2 text-xs">
                      <Check className="h-3.5 w-3.5 text-brand-600 mt-0.5 shrink-0" />
                      {f}
                    </li>
                  ))}
                </ul>
                {price > 0 && (!isCurrentPlan || renewSoon) && (
                  <SubscribeButton
                    label={isCurrentPlan ? `Renew ${plan.name}` : `${paid ? "Switch" : "Upgrade"} to ${plan.name}`}
                    variant={isCurrentPlan ? "outline" : "default"}
                    renewing={isCurrentPlan} defaultPhone={phone} providers={providers}
                    plan={{ id: plan.id, name: plan.name, price, interval: plan.interval }} />
                )}
                {price > 0 && isCurrentPlan && !renewSoon && (
                  <p className="text-center text-xs text-muted-foreground">You can renew 7 days before it ends.</p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Payment history */}
      {payments.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-brand-600" />
              <CardTitle className="text-sm">Payment history</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="divide-y p-0">
            {payments.map((p) => {
              const s = STATUS_LABEL[p.status] ?? { text: p.status, variant: "secondary" as const };
              const meta = (p.metadata ?? {}) as { plan_name?: string };
              const inv = invoiceFor.get(p.id);
              return (
                <div key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-6 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{meta.plan_name ?? "Subscription"} · {formatCurrency(Number(p.amount), p.currency)}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(p.created_at)} · {PROVIDER_LABEL[p.provider] ?? p.provider}
                      {p.phone_number && p.provider !== "TEST" ? ` · ${maskPhone(p.phone_number)}` : ""}
                      {inv ? ` · Invoice ${inv}` : ""}
                    </p>
                    {p.status === "FAILED" && p.failure_reason && <p className="text-xs text-muted-foreground">{p.failure_reason}</p>}
                  </div>
                  <Badge variant={s.variant}>{s.text}</Badge>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      <p className="text-xs text-muted-foreground">
        Payments go through MTN Mobile Money and Airtel Money: you confirm each one with your own PIN, and BizMind never sees it.
        Plans last 30 days; mobile money doesn&apos;t renew automatically, so we remind you before yours ends.
      </p>
    </div>
  );
}
