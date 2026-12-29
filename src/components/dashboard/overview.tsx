"use client";

import Link from "next/link";
import {
  Lightbulb, TrendingUp, FileText, MessageSquare,
  Store, ArrowRight, Sparkles
} from "lucide-react";
import type { Profile, Business, Subscription } from "@/types/database";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import { PlanUsageCard } from "@/components/billing/plan-usage";
import type { PlanUsage } from "@/lib/billing/limits";

interface Props {
  profile: Profile | null;
  businesses: Business[];
  subscription: (Subscription & { subscription_plans: { name: string; price_rwf: number } | null }) | null;
  planCount: number;
  conversationCount: number;
  planUsage: PlanUsage | null;
  /** Free mode (payments off): no plan badge, upgrade notice, renewal banner or usage meters */
  billingOn: boolean;
}

const QUICK_ACTIONS = [
  {
    title: "Find a Business",
    description: "Explore ideas that fit your budget and skills",
    href: "/dashboard/discover",
    icon: Lightbulb,
    color: "text-yellow-600",
    bg: "bg-yellow-50 dark:bg-yellow-950",
  },
  {
    title: "Explore a Market",
    description: "Check demand, competition, and prices",
    href: "/dashboard/market",
    icon: TrendingUp,
    color: "text-blue-600",
    bg: "bg-blue-50 dark:bg-blue-950",
  },
  {
    title: "Build a Business Plan",
    description: "Turn your idea into clear next steps",
    href: "/dashboard/plans",
    icon: FileText,
    color: "text-purple-600",
    bg: "bg-purple-50 dark:bg-purple-950",
  },
  {
    title: "Ask for Advice",
    description: "Get help with a business decision",
    href: "/dashboard/advisor",
    icon: MessageSquare,
    color: "text-green-600",
    bg: "bg-green-50 dark:bg-green-950",
  },
];

export function DashboardOverview({
  profile,
  businesses,
  subscription,
  planCount,
  conversationCount,
  planUsage,
  billingOn,
}: Props) {
  const firstName = profile?.full_name?.split(" ")[0] || "there";
  const isFreePlan = !subscription || subscription.subscription_plans?.price_rwf === 0;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      {/* Welcome */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Good {getTimeOfDay()}, {firstName} 👋
          </h1>
          <p className="text-muted-foreground mt-1">
            Here&apos;s what is happening with your businesses today.
          </p>
        </div>
        {billingOn && <div className="flex items-center gap-2 shrink-0">
          <Badge variant={isFreePlan ? "secondary" : "default"} className="text-xs">
            {subscription?.subscription_plans?.name || "Free"} Plan
          </Badge>
        </div>}
      </div>

      {/* Upgrade notice for free users */}
      {billingOn && isFreePlan && (
        <Card className="border-brand-200 bg-brand-50/60 dark:border-brand-900 dark:bg-brand-950/20">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-md bg-brand-100 p-2 dark:bg-brand-900/40">
                <Sparkles className="h-4 w-4 text-brand-700 dark:text-brand-300" />
              </div>
              <div>
                <p className="font-medium text-sm">Want more room to grow?</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Explore more ideas and get deeper business guidance.
                </p>
              </div>
            </div>
            <Link href="/dashboard/subscription" className="sm:shrink-0">
              <Button size="sm" className="w-full sm:w-auto">View plans</Button>
            </Link>
          </CardContent>
        </Card>
      )}

      {/* Stats row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard title="Businesses" value={businesses.length} description="active" icon={Store} />
        <StatCard title="Business Plans" value={planCount} description="created" icon={FileText} />
        <StatCard title="Advisor Chats" value={conversationCount} description="started" icon={MessageSquare} />
      </div>

      {planUsage?.expiresAt && planUsage.planSlug !== "free" && (() => {
        const days = planUsage.daysLeft ?? 0;
        if (!planUsage.inGrace && days > 3) return null;
        return (
          <Card className={planUsage.inGrace ? "border-destructive/50" : "border-amber-300 dark:border-amber-800"}>
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm">
                {planUsage.inGrace
                  ? `Your ${planUsage.planName} plan has ended. Renew within 3 days of ${formatDate(planUsage.expiresAt)} to keep your limits.`
                  : `Your ${planUsage.planName} plan ends in ${days} day${days === 1 ? "" : "s"} (${formatDate(planUsage.expiresAt)}).`}
              </p>
              <Link href="/dashboard/subscription" className="sm:shrink-0">
                <Button size="sm" className="w-full sm:w-auto">Renew {planUsage.planName}</Button>
              </Link>
            </CardContent>
          </Card>
        );
      })()}

      {planUsage && <PlanUsageCard plan={planUsage} />}

      {/* Quick Actions */}
      <div>
        <h2 className="text-lg font-semibold mb-4">What would you like to do?</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {QUICK_ACTIONS.map((action) => (
            <Link key={action.href} href={action.href} className="group">
              <Card className="h-full hover:shadow-md transition-shadow cursor-pointer">
                <CardContent className="p-5 space-y-3">
                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${action.bg}`}>
                    <action.icon className={`h-5 w-5 ${action.color}`} />
                  </div>
                  <div>
                    <h3 className="font-semibold text-sm group-hover:text-primary transition-colors">
                      {action.title}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                      {action.description}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-1 transition-all" />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </div>

      {/* My Businesses */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">My Businesses</h2>
          <Link href="/dashboard/business">
            <Button variant="ghost" size="sm">View all <ArrowRight className="h-4 w-4" /></Button>
          </Link>
        </div>
        {businesses.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12 text-center space-y-4">
              <Store className="h-12 w-12 text-muted-foreground/40" />
              <div>
                <p className="font-medium">No businesses yet</p>
                <p className="text-sm text-muted-foreground mt-1">
                  Add your business, or find an idea to get started.
                </p>
              </div>
              <div className="flex gap-2">
                <Link href="/dashboard/discover">
                  <Button size="sm">Discover Ideas</Button>
                </Link>
                <Link href="/dashboard/business/new">
                  <Button size="sm" variant="outline">Add Business</Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {businesses.slice(0, 3).map((biz) => (
              <Link key={biz.id} href={`/dashboard/business/${biz.id}`}>
                <Card className="hover:shadow-md transition-shadow cursor-pointer">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">{biz.name}</CardTitle>
                    <CardDescription className="text-xs">
                      {biz.description || "No description"}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center justify-between">
                      <Badge variant={biz.status === "ACTIVE" ? "success" : "secondary"} className="text-xs">
                        {biz.status}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        Since {biz.founded_date ? formatDate(biz.founded_date) : formatDate(biz.created_at)}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>

    </div>
  );
}

function StatCard({ title, value, description, icon: Icon }: {
  title: string; value: number; description: string; icon: React.ElementType;
}) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-sm text-muted-foreground">{title}</p>
            <p className="text-2xl font-bold mt-1">{value}</p>
            <p className="text-xs text-muted-foreground">{description}</p>
          </div>
          <div className="p-2 bg-muted rounded-lg">
            <Icon className="h-4 w-4 text-muted-foreground" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function getTimeOfDay(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  return "evening";
}
