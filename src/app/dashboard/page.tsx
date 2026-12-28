import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { DashboardOverview } from "@/components/dashboard/overview";
import { getPlanUsage } from "@/lib/billing/limits";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const [profileResult, businessesResult, subscriptionResult, plansResult, conversationsResult, planUsage] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase.from("businesses").select("*").eq("owner_id", user.id).eq("status", "ACTIVE"),
    supabase
      .from("subscriptions")
      .select("*, subscription_plans(*)")
      .eq("user_id", user.id)
      .eq("status", "ACTIVE")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("business_plans")
      .select("id", { count: "exact", head: true })
      .eq("created_by", user.id),
    supabase
      .from("ai_conversations")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id),
    getPlanUsage(supabase),
  ]);

  return (
    <DashboardOverview
      profile={profileResult.data}
      businesses={businessesResult.data || []}
      subscription={subscriptionResult.data}
      planCount={plansResult.count || 0}
      conversationCount={conversationsResult.count || 0}
      planUsage={planUsage}
    />
  );
}
