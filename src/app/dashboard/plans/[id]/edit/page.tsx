import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { PlanEditor } from "@/components/plans/plan-editor";
import { parsePlan } from "@/lib/plans";

export const metadata = { title: "Edit business plan" };
export const dynamic = "force-dynamic";

export default async function EditBusinessPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { data: plan } = await supabase.from("business_plans").select("id, title, content, version, businesses(name)").eq("id", id).maybeSingle();
  if (!plan) notFound();
  const businessName = (plan.businesses as unknown as { name: string } | null)?.name ?? "Business";

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex items-start gap-3">
        <Link href={`/dashboard/plans/${id}`}><Button variant="ghost" size="icon" className="mt-0.5" aria-label="Back to the plan"><ArrowLeft className="h-4 w-4" /></Button></Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Edit: {plan.title}</h1>
          <p className="text-sm text-muted-foreground">{businessName} · now at version {plan.version}. Saving makes version {plan.version + 1}.</p>
        </div>
      </div>
      <PlanEditor kind="business" id={id} initial={parsePlan(plan.content)} cancelHref={`/dashboard/plans/${id}`} />
    </div>
  );
}
