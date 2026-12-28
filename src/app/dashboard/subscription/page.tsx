import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { Check, CreditCard } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatDate } from "@/lib/utils";
import Link from "next/link";
import { getPlanUsage } from "@/lib/billing/limits";
import { PlanUsageCard } from "@/components/billing/plan-usage";

export const metadata = { title: "Subscription" };

export default async function SubscriptionPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const [plansResult, subResult, planUsage] = await Promise.all([
    supabase.from("subscription_plans").select("*").eq("is_active", true).order("sort_order"),
    supabase.from("subscriptions").select("*, subscription_plans(*)").eq("user_id", user.id).eq("status", "ACTIVE").maybeSingle(),
    getPlanUsage(supabase),
  ]);

  type PlanRow = { id: string; name: string; slug: string; description: string | null; price_rwf: number; features: unknown; sort_order: number };
  type SubWithPlan = { id: string; status: string; expires_at: string | null; subscription_plans: PlanRow | null };

  const plans = (plansResult.data || []) as PlanRow[];
  const currentSub = subResult.data as SubWithPlan | null;
  const currentPlanSlug = planUsage?.planSlug || currentSub?.subscription_plans?.slug || "free";

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Subscription</h1>
        <p className="text-muted-foreground text-sm mt-1">Manage your plan and billing.</p>
      </div>

      {/* Current plan */}
      {currentSub && (
        <Card className="border-brand-200 bg-brand-50/50 dark:bg-brand-950/20">
          <CardHeader>
            <div className="flex items-center gap-3">
              <CreditCard className="h-5 w-5 text-brand-600" />
              <div>
                <CardTitle className="text-sm">Current Plan</CardTitle>
                <CardDescription>
                  {currentSub.subscription_plans?.name} ·{" "}
                  {currentSub.expires_at ? `Renews ${formatDate(currentSub.expires_at)}` : "Active"}
                </CardDescription>
              </div>
              <Badge variant="success" className="ml-auto">Active</Badge>
            </div>
          </CardHeader>
        </Card>
      )}

      {planUsage && <PlanUsageCard plan={planUsage} showUpgradeLink={false} />}

      {/* Plans grid */}
      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
        {plans.map((plan) => {
          const isCurrentPlan = plan.slug === currentPlanSlug;
          const features = Array.isArray(plan.features) ? plan.features as string[] : [];
          return (
            <Card key={plan.id} className={isCurrentPlan ? "border-brand-500 shadow-sm" : ""}>
              <CardHeader className="pb-3">
                {isCurrentPlan && (
                  <Badge className="w-fit mb-2 bg-brand-600 text-white text-xs">Current Plan</Badge>
                )}
                <CardTitle className="text-base">{plan.name}</CardTitle>
                <CardDescription className="text-xs">{plan.description}</CardDescription>
                <div className="pt-1">
                  <span className="text-2xl font-bold">{formatCurrency(Number(plan.price_rwf))}</span>
                  <span className="text-muted-foreground text-sm">/month</span>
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
                {!isCurrentPlan && (
                  <Button size="sm" className="w-full" disabled={plan.slug === "free"}>
                    {plan.slug === "free" ? "Free Forever" : `Upgrade to ${plan.name}`}
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <p className="text-xs text-muted-foreground">
        Payments processed securely via MTN Mobile Money and Airtel Money.
        Mobile money payment integration coming in Milestone 6.
      </p>
    </div>
  );
}
