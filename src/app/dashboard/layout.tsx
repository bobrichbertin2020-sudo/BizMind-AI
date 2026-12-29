import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DashboardShell } from "@/components/dashboard/shell";
import { isBillingEnabled } from "@/lib/billing/switch";
import type { Profile } from "@/types/database";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) redirect("/auth/login");

  const { data } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  const profile = data as Profile | null;

  if (profile?.is_suspended) {
    redirect("/suspended");
  }

  if (!profile?.onboarding_completed) {
    redirect("/onboarding");
  }

  const billingOn = await isBillingEnabled(supabase);

  return <DashboardShell user={user} profile={profile} billingOn={billingOn}>{children}</DashboardShell>;
}
