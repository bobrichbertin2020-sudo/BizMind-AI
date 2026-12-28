import Link from "next/link";
import { Gauge } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { LIMIT_LABELS, isUnlimited, visibleLimitKeys, type PlanUsage } from "@/lib/billing/limits";

/** "7 of 10 AI messages today" meters for the user's plan. */
export function PlanUsageCard({ plan, showUpgradeLink = true }: { plan: PlanUsage; showUpgradeLink?: boolean }) {
  const keys = visibleLimitKeys(plan);
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <Gauge className="h-4 w-4 text-brand-600" />
          <CardTitle className="text-sm">Your {plan.planName} plan usage</CardTitle>
        </div>
        <CardDescription className="text-xs">
          {plan.isStaff
            ? "Staff accounts have no limits."
            : !isUnlimited(plan.limits.business_ideas_total)
              ? "AI messages reset at midnight (Rwanda time). Business ideas are a one-time allowance on this plan: upgrade for unlimited ideas."
              : "Daily counts reset at midnight and monthly counts on the 1st (Rwanda time)."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {keys.map((key) => {
          const limit = plan.limits[key];
          const used = plan.usage[key];
          const unlimited = isUnlimited(limit);
          const pct = unlimited ? 0 : limit === 0 ? 100 : Math.min(100, Math.round((used / limit) * 100));
          const full = !unlimited && used >= limit;
          const { label, period } = LIMIT_LABELS[key];
          return (
            <div key={key} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span>{label}{period && <span className="text-muted-foreground"> {period}</span>}</span>
                <span className={cn("tabular-nums text-xs", full ? "font-semibold text-destructive" : "text-muted-foreground")}>
                  {unlimited ? `${used} · unlimited` : `${used} of ${limit}`}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-secondary" role="progressbar"
                aria-label={label} aria-valuemin={0} aria-valuemax={unlimited ? undefined : limit} aria-valuenow={used}>
                <div className={cn("h-full rounded-full transition-all", full ? "bg-destructive" : pct >= 80 ? "bg-amber-500" : "bg-brand-600")}
                  style={{ width: `${unlimited ? 100 : pct}%`, opacity: unlimited ? 0.25 : 1 }} />
              </div>
            </div>
          );
        })}
        {showUpgradeLink && !plan.isStaff && keys.some((k) => !isUnlimited(plan.limits[k]) && plan.usage[k] >= plan.limits[k]) && (
          <Link href="/dashboard/subscription" className="inline-block py-1 text-sm font-medium text-brand-600 underline-offset-4 hover:underline">
            Upgrade for higher limits →
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
