import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, MessageSquare, Pencil } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DownloadButton } from "@/components/shared/download-button";
import { PlanView } from "@/components/ideas/section-views";
import { DeletePlanButton, RenamePlanButton, RestorePlanButton } from "@/components/plans/plan-actions";
import { parsePlan, planIsEmpty } from "@/lib/plans";
import { cn, formatDate, formatRelativeTime } from "@/lib/utils";
import type { BusinessPlanVersion } from "@/types/database";

export const dynamic = "force-dynamic";

const SOURCE_LABEL: Record<string, string> = { copy: "Copied from the idea", user: "Edited", restore: "Restored", new: "Created" };
const uuidRe = /^[0-9a-f-]{36}$/i;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidRe.test(id)) return { title: "Business plan" };
  const supabase = await createClient();
  const { data } = await supabase.from("business_plans").select("title").eq("id", id).maybeSingle();
  return { title: data?.title || "Business plan" };
}

export default async function BusinessPlanPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ v?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!uuidRe.test(id)) notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { data: plan } = await supabase.from("business_plans")
    .select("id, title, business_id, idea_id, version, updated_at, content, businesses(name)").eq("id", id).maybeSingle();
  if (!plan) notFound();
  const businessName = (plan.businesses as unknown as { name: string } | null)?.name ?? "Business";

  const { data: history } = await supabase.from("business_plan_versions")
    .select("id, version_no, source, note, created_at, content").eq("plan_id", id).order("version_no", { ascending: false }).limit(100);
  const versions = (history ?? []) as Pick<BusinessPlanVersion, "id" | "version_no" | "source" | "note" | "created_at" | "content">[];
  const current = versions[0] ?? null;
  const shown = sp.v && uuidRe.test(sp.v) ? versions.find((v) => v.id === sp.v) ?? current : current;
  const isOld = !!shown && !!current && shown.id !== current.id;
  const content = parsePlan(shown?.content ?? plan.content);
  const base = `/dashboard/plans/${id}`;

  const historyList = (
    <ul className="space-y-0.5">
      {versions.map((v) => (
        <li key={v.id}>
          <Link href={v.id === current?.id ? base : `${base}?v=${v.id}`}
            className={cn("block rounded-md px-2 py-2.5 text-xs hover:bg-accent lg:py-1.5", v.id === shown?.id && "bg-accent")}>
            <span className="font-medium">Version {v.version_no}</span>
            {v.id === current?.id && <Badge variant="success" className="ml-1.5 px-1.5 py-0 text-[10px]">current</Badge>}
            <span className="block text-muted-foreground">{SOURCE_LABEL[v.source] ?? v.source} · {formatRelativeTime(v.created_at)}</span>
            {v.note && <span className="block truncate text-muted-foreground" title={v.note}>“{v.note}”</span>}
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex items-start gap-3">
        <Link href="/dashboard/plans"><Button variant="ghost" size="icon" className="mt-0.5" aria-label="Back to plans"><ArrowLeft className="h-4 w-4" /></Button></Link>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight">{plan.title}</h1>
          <p className="text-sm text-muted-foreground">
            <Link href={`/dashboard/business/${plan.business_id}`} className="hover:underline">{businessName}</Link>
            {shown && <> · Version {shown.version_no} · {formatDate(shown.created_at)}</>}
            {plan.idea_id && <> · <Link href={`/dashboard/ideas/${plan.idea_id}?tab=plan`} className="hover:underline">from an idea</Link></>}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {isOld ? (
          <>
            <Link href={base}><Button size="sm" variant="outline">Back to current</Button></Link>
            <RestorePlanButton planId={id} versionId={shown!.id} versionNo={shown!.version_no} />
          </>
        ) : (
          <Link href={`${base}/edit`}><Button size="sm"><Pencil className="h-4 w-4" /> Edit plan</Button></Link>
        )}
        <DownloadButton href={`/api/export/plans/${id}/pdf${isOld ? `?v=${shown!.id}` : ""}`} kind="pdf" label={isOld ? `PDF of version ${shown!.version_no}` : "Download PDF"} />
        <RenamePlanButton id={id} title={plan.title} />
        <Link href={`/dashboard/chat?business=${plan.business_id}&prompt=${encodeURIComponent(`Read my business plan "${plan.title.slice(0, 80)}" for ${businessName.slice(0, 60)} and tell me what to improve first.`)}`}>
          <Button size="sm" variant="outline"><MessageSquare className="h-4 w-4" /> Ask BizMind</Button>
        </Link>
        <DeletePlanButton id={id} title={plan.title} versions={versions.length} />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_240px]">
        <div className="min-w-0 space-y-4">
          {isOld && (
            <div className="rounded-md border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:bg-yellow-950/30">
              You are looking at an older version ({shown!.version_no}). The current version is {current!.version_no}.
            </div>
          )}
          {planIsEmpty(content) ? (
            <Card><CardContent className="space-y-3 p-6 text-sm">
              <p className="text-muted-foreground">This plan is empty.</p>
              {!isOld && <Link href={`${base}/edit`}><Button size="sm"><Pencil className="h-4 w-4" /> Write the plan</Button></Link>}
            </CardContent></Card>
          ) : <PlanView c={content} />}
        </div>

        <details className="rounded-lg border bg-card lg:hidden">
          <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold">Version history ({versions.length})</summary>
          <div className="px-2 pb-2">{historyList}</div>
        </details>
        <aside className="hidden rounded-lg border bg-card p-2 lg:block">
          <p className="px-2 py-1.5 text-sm font-semibold">Version history</p>
          {historyList}
        </aside>
      </div>
    </div>
  );
}
