import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PlanEditor } from "@/components/plans/plan-editor";
import { parsePlan } from "@/lib/plans";

export const metadata = { title: "Edit idea plan" };
export const dynamic = "force-dynamic";

/** Edit an idea's plan by hand. Saved as a new version of the idea's Plan section. */
export default async function EditIdeaPlanPage({ params }: { params: Promise<{ ideaId: string }> }) {
  const { ideaId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(ideaId)) notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { data: idea } = await supabase.from("business_ideas").select("id, title").eq("id", ideaId).eq("user_id", user.id).maybeSingle();
  if (!idea) notFound();
  const { data: section } = await supabase.from("idea_sections").select("status, current_version_id").eq("idea_id", ideaId).eq("section_type", "plan").maybeSingle();
  if (!section) notFound();
  const { data: version } = section.current_version_id
    ? await supabase.from("idea_section_versions").select("content, version_no").eq("id", section.current_version_id).maybeSingle()
    : { data: null };
  const back = `/dashboard/ideas/${ideaId}?tab=plan`;

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex items-start gap-3">
        <Link href={back}><Button variant="ghost" size="icon" className="mt-0.5" aria-label="Back to the idea"><ArrowLeft className="h-4 w-4" /></Button></Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Edit plan: {idea.title}</h1>
          <p className="text-sm text-muted-foreground">
            {version ? <>Now at version {version.version_no}. Saving makes version {version.version_no + 1}; you can go back to any version later.</> : "Write the plan yourself, or go back and let BizMind write it."}
          </p>
        </div>
      </div>
      {section.status === "generating" ? (
        <Card><CardContent className="flex items-center gap-3 p-6 text-sm">
          <Loader2 className="h-4 w-4 animate-spin" /> BizMind is writing this plan right now. Come back in a moment to change it.
        </CardContent></Card>
      ) : (
        <PlanEditor kind="idea" id={ideaId} initial={parsePlan(version?.content)} cancelHref={back} />
      )}
    </div>
  );
}
