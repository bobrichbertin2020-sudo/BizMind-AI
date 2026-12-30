import Link from "next/link";
import { redirect } from "next/navigation";
import { FileText, Lightbulb, Loader2, MessageSquare, Pencil, Store } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DownloadButton } from "@/components/shared/download-button";
import { NewPlanButton } from "@/components/plans/plan-actions";
import { loadPlanList, type PlanListItem } from "@/lib/plans";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Business Plans" };
export const dynamic = "force-dynamic";

export default async function PlansPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { ideaPlans, businessPlans, businesses, copyable } = await loadPlanList(supabase, user.id);
  const nothing = ideaPlans.length === 0 && businessPlans.length === 0;

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Business Plans</h1>
          <p className="mt-1 text-sm text-muted-foreground">All your plans in one place: read, change, see old versions and download them as PDF.</p>
        </div>
        <NewPlanButton businesses={businesses} ideas={copyable} />
      </div>

      {nothing ? (
        <Card className="border-2 border-dashed">
          <CardContent className="flex flex-col items-center gap-4 py-14 text-center">
            <FileText className="h-10 w-10 text-primary" />
            <div>
              <CardTitle className="mb-2 text-lg">No plans yet</CardTitle>
              <CardDescription className="max-w-md">
                Save a business idea from the chat and BizMind writes its plan for you. You can then change it here.
              </CardDescription>
            </div>
            <Link href="/dashboard/chat"><Button><MessageSquare className="h-4 w-4" /> Find an idea with BizMind</Button></Link>
          </CardContent>
        </Card>
      ) : (
        <>
          <Section
            icon={Store} title="My businesses" empty={businesses.length
              ? "None of your businesses has a plan yet. Press “New plan for a business”."
              : "When you start a business from an idea, its plan is copied here."}
            items={businessPlans}
          />
          <Section icon={Lightbulb} title="My ideas" empty="No ideas yet." items={ideaPlans} />
        </>
      )}
    </div>
  );
}

function Section({ icon: Icon, title, items, empty }: { icon: React.ElementType; title: string; items: PlanListItem[]; empty: string }) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-base font-semibold"><Icon className="h-4 w-4 text-primary" /> {title}</h2>
      {items.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : (
        <div className="grid gap-3 md:grid-cols-2">
          {items.map((p) => <PlanCard key={`${p.kind}-${p.id}`} p={p} />)}
        </div>
      )}
    </section>
  );
}

function PlanCard({ p }: { p: PlanListItem }) {
  const ready = p.versionNo !== null;
  return (
    <Card className="flex flex-col">
      <CardContent className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 font-semibold">{p.title}</p>
            <p className="text-xs text-muted-foreground">{p.subtitle}</p>
          </div>
          {p.status === "generating" ? (
            <Badge variant="info" className="shrink-0 gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Writing…</Badge>
          ) : ready ? (
            <Badge variant="secondary" className="shrink-0">Version {p.versionNo}</Badge>
          ) : (
            <Badge variant="outline" className="shrink-0">{p.status === "failed" ? "Not written" : "Not written yet"}</Badge>
          )}
        </div>
        <p className="line-clamp-3 flex-1 text-sm text-muted-foreground">{p.summary || "No summary written yet."}</p>
        <div>
          <div className="mb-1 flex justify-between text-[11px] text-muted-foreground">
            <span>{p.progress.done} of {p.progress.total} parts written</span>
            {p.updatedAt && <span>Changed {formatDate(p.updatedAt)}</span>}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-primary" style={{ width: `${(p.progress.done / p.progress.total) * 100}%` }} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={p.href}><Button size="sm">Open</Button></Link>
          {p.status !== "generating" && (
            <Link href={p.editHref}><Button size="sm" variant="outline"><Pencil className="h-4 w-4" /> Edit</Button></Link>
          )}
          {ready && <DownloadButton href={p.pdfHref} kind="pdf" label="PDF" />}
        </div>
      </CardContent>
    </Card>
  );
}
