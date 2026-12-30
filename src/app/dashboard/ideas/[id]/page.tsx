import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  AlertTriangle, ArrowLeft, CheckCircle2, Clock, History, Loader2, MapPin, MessageSquare,
  Store, TrendingUp, Users, Wallet, XCircle,
  FileDown,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, formatCurrency, formatDate, formatRelativeTime } from "@/lib/utils";
import type { BusinessIdea, IdeaSectionType, IdeaSectionVersion } from "@/types/database";
import { IdeaActions } from "./idea-actions";
import { IDEA_STATUS_LABEL as STATUS_LABEL } from "@/lib/ideas";
import { SECTION_META, SECTION_ORDER } from "@/lib/idea-sections";
import { loadIdeaSections, loadVersionLines, type LoadedSection } from "@/lib/idea-workspace";
import { SectionContent } from "@/components/ideas/section-views";
import { AutoGenerate, RegenerateButton, RestoreButton } from "@/components/ideas/section-controls";

export const dynamic = "force-dynamic";

type Tab = "overview" | IdeaSectionType;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("business_ideas").select("title").eq("id", id).maybeSingle();
  return { title: data?.title || "Idea" };
}

const SOURCE_LABEL: Record<string, string> = { ai: "Written by BizMind", user: "Edited by you", restore: "Restored" };

export default async function IdeaDetailPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; v?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const tab: Tab = SECTION_ORDER.includes(sp.tab as IdeaSectionType) ? (sp.tab as IdeaSectionType) : "overview";

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { data } = await supabase.from("business_ideas").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const idea = data as BusinessIdea;
  const s = STATUS_LABEL[idea.status] ?? STATUS_LABEL.IDEA;
  const started = idea.status === "STARTED" && idea.business_id;

  const sections = await loadIdeaSections(supabase, idea.id);
  // Only brand-new sections are generated automatically; failed ones wait for the user to retry
  const pending = SECTION_ORDER.filter((t) => sections[t] && !sections[t]!.version && sections[t]!.section.status === "pending");

  const base = `/dashboard/ideas/${idea.id}`;
  const tabs: { id: Tab; label: string }[] = [
    { id: "overview", label: "Overview" },
    ...SECTION_ORDER.map((t) => ({ id: t as Tab, label: SECTION_META[t].short })),
  ];

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex items-start gap-3">
        <Link href="/dashboard/ideas">
          <Button variant="ghost" size="icon" className="mt-0.5"><ArrowLeft className="h-4 w-4" /></Button>
        </Link>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{idea.title}</h1>
            <Badge variant={s.variant}>{s.label}</Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {[idea.industry_name, idea.location].filter(Boolean).join(" · ") || "Business idea"} · saved {formatDate(idea.created_at)}
            <span className="ml-2 font-mono text-[11px] opacity-70" title="This idea's ID — all its data is stored under it">#{idea.id.slice(0, 8)}</span>
          </p>
          <div className="mt-3">
            <a href={`/api/export/ideas/${idea.id}/pdf`} download>
              <Button type="button" variant="outline" size="sm"><FileDown className="h-4 w-4" /> Download PDF</Button>
            </a>
          </div>
        </div>
      </div>

      {pending.length > 0 && <AutoGenerate ideaId={idea.id} pending={pending} />}

      {/* Tabs */}
      <nav className="flex flex-wrap gap-1 rounded-md bg-muted p-1 text-muted-foreground">
        {tabs.map((t) => {
          const sec = t.id === "overview" ? null : sections[t.id];
          return (
            <Link
              key={t.id}
              href={t.id === "overview" ? base : `${base}?tab=${t.id}`}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-sm px-3 py-2.5 [@media(pointer:fine)]:py-1.5 text-sm font-medium transition-all",
                tab === t.id ? "bg-background text-foreground shadow-sm" : "hover:text-foreground"
              )}
            >
              {t.label}
              {sec && <StatusDot section={sec} />}
            </Link>
          );
        })}
      </nav>

      {tab === "overview" ? (
        <Overview idea={idea} started={!!started} sections={sections} base={base} />
      ) : (
        <SectionTab
          idea={idea}
          type={tab}
          loaded={sections[tab]}
          viewVersionId={sp.v && /^[0-9a-f-]{36}$/i.test(sp.v) ? sp.v : null}
          base={base}
          supabase={supabase}
        />
      )}
    </div>
  );
}

function StatusDot({ section }: { section: LoadedSection }) {
  const st = section.section.status;
  if (st === "generating") return <Loader2 className="h-3 w-3 animate-spin" />;
  if (st === "failed") return <XCircle className="h-3 w-3 text-destructive" />;
  if (section.version) return <span className="text-[10px] tabular-nums opacity-70">v{section.version.version_no}</span>;
  return <Clock className="h-3 w-3 opacity-60" />;
}

// ------------------------------------------------------------------
// One section: current (or an old) version + history
// ------------------------------------------------------------------
async function SectionTab({ idea, type, loaded, viewVersionId, base, supabase }: {
  idea: BusinessIdea;
  type: IdeaSectionType;
  loaded: LoadedSection | null;
  viewVersionId: string | null;
  base: string;
  supabase: Awaited<ReturnType<typeof createClient>>;
}) {
  if (!loaded) return <p className="text-sm text-muted-foreground">This section isn&apos;t available.</p>;
  const tabHref = `${base}?tab=${type}`;

  const { data: history } = await supabase.from("idea_section_versions")
    .select("id, version_no, source, instruction, created_at")
    .eq("section_id", loaded.section.id)
    .order("version_no", { ascending: false })
    .limit(50);
  const versions = (history ?? []) as Pick<IdeaSectionVersion, "id" | "version_no" | "source" | "instruction" | "created_at">[];

  // Viewing an old version? It must belong to this idea's section.
  let shown = { version: loaded.version, financeLines: loaded.financeLines, inventoryLines: loaded.inventoryLines };
  if (viewVersionId && viewVersionId !== loaded.version?.id) {
    const { data: v } = await supabase.from("idea_section_versions").select("*")
      .eq("id", viewVersionId).eq("section_id", loaded.section.id).maybeSingle();
    if (v) shown = { version: v as IdeaSectionVersion, ...(await loadVersionLines(supabase, v as IdeaSectionVersion)) };
  }
  const isOld = !!shown.version && shown.version.id !== loaded.version?.id;
  const st = loaded.section.status;

  const historyList = (
    <>
      {versions.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">No versions yet.</p>}
      <ul className="space-y-0.5">
        {versions.map((v) => {
          const isCurrent = v.id === loaded.version?.id;
          const isShown = v.id === shown.version?.id;
          return (
            <li key={v.id}>
              <Link
                href={isCurrent ? tabHref : `${tabHref}&v=${v.id}`}
                className={cn("block rounded-md px-2 py-2.5 lg:py-1.5 text-xs hover:bg-accent", isShown && "bg-accent")}
              >
                <span className="font-medium">Version {v.version_no}</span>
                {isCurrent && <Badge variant="success" className="ml-1.5 px-1.5 py-0 text-[10px]">current</Badge>}
                <span className="block text-muted-foreground">{SOURCE_LABEL[v.source]} · {formatRelativeTime(v.created_at)}</span>
                {v.instruction && <span className="block text-muted-foreground truncate" title={v.instruction}>“{v.instruction}”</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );

  return (
    <div className="grid lg:grid-cols-[1fr_240px] gap-6 items-start">
      <div className="space-y-4 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[200px]">
            <h2 className="text-lg font-semibold">{SECTION_META[type].label}</h2>
            <p className="text-xs text-muted-foreground">
              {shown.version
                ? <>Version {shown.version.version_no} · {SOURCE_LABEL[shown.version.source]} · {formatDate(shown.version.created_at)}</>
                : SECTION_META[type].description}
            </p>
          </div>
          {isOld ? (
            <>
              <Link href={tabHref}><Button size="sm" variant="outline">Back to current</Button></Link>
              <RestoreButton ideaId={idea.id} versionId={shown.version!.id} versionNo={shown.version!.version_no} backHref={tabHref} />
            </>
          ) : st !== "generating" && (
            <>
              {type === "plan" && (
                <Link href={`/dashboard/plans/idea/${idea.id}/edit`}><Button size="sm" variant="outline">Edit it myself</Button></Link>
              )}
              <RegenerateButton ideaId={idea.id} type={type}
                label={loaded.version ? "Regenerate" : "Generate"} variant={loaded.version ? "outline" : "default"} />
            </>
          )}
        </div>

        {isOld && (
          <div className="rounded-md border border-yellow-300 bg-yellow-50 dark:bg-yellow-950/30 px-3 py-2 text-sm">
            You are looking at an older version ({shown.version!.version_no}). The current version is {loaded.version?.version_no}.
          </div>
        )}
        {shown.version?.instruction && (
          <p className="text-xs text-muted-foreground italic">Your request for this version: “{shown.version.instruction}”</p>
        )}

        {st === "generating" && !isOld && (
          <Card><CardContent className="p-6 flex items-center gap-3 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" /> BizMind is writing this section…
          </CardContent></Card>
        )}
        {st === "failed" && !isOld && (
          <Card className="border-destructive/40"><CardContent className="p-4 text-sm flex items-center gap-2">
            <XCircle className="h-4 w-4 text-destructive" /> The last attempt didn&apos;t work. Press {loaded.version ? "Regenerate" : "Generate"} to try again.
          </CardContent></Card>
        )}
        {shown.version ? (
          <SectionContent type={type} content={shown.version.content}
            financeLines={shown.financeLines} inventoryLines={shown.inventoryLines} />
        ) : st !== "generating" && st !== "failed" && (
          <Card><CardContent className="p-6 text-sm text-muted-foreground">Not written yet.</CardContent></Card>
        )}
      </div>

      {/* History: always shown beside the section on large screens, a fold-out list below it on phones */}
      <details className="lg:hidden rounded-lg border bg-card">
        <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 text-sm font-semibold">
          <History className="h-4 w-4" /> History
          <span className="font-normal text-muted-foreground">({versions.length} version{versions.length === 1 ? "" : "s"})</span>
        </summary>
        <div className="p-2 pt-0">{historyList}</div>
      </details>
      <Card className="hidden lg:block">
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><History className="h-4 w-4" /> History</CardTitle></CardHeader>
        <CardContent className="p-2 pt-0">{historyList}</CardContent>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------
// Overview
// ------------------------------------------------------------------
function Overview({ idea, started, sections, base }: {
  idea: BusinessIdea;
  started: boolean;
  sections: Record<IdeaSectionType, LoadedSection | null>;
  base: string;
}) {
  const steps = Array.isArray(idea.next_steps) ? (idea.next_steps as string[]) : [];
  const risks = Array.isArray(idea.risks) ? (idea.risks as string[]) : [];

  return (
    <div className="space-y-6">
      <Card className="border-brand-200 bg-brand-50/40 dark:bg-brand-950/20">
        <CardContent className="p-4 flex flex-wrap items-center gap-3">
          {started ? (
            <>
              <CheckCircle2 className="h-5 w-5 text-green-600" />
              <p className="text-sm flex-1 min-w-[200px]">
                You started this business on {formatDate(idea.started_at ?? idea.updated_at)}.
              </p>
              <Link href={`/dashboard/business/${idea.business_id}`}><Button><Store className="h-4 w-4" /> Open business</Button></Link>
            </>
          ) : (
            <>
              <p className="text-sm flex-1 min-w-[200px]">
                Keep refining this idea with BizMind, or tell us when you&apos;ve started — we&apos;ll set up your business so you can track money, stock and staff.
              </p>
              <Link href={`/dashboard/chat?idea=${idea.id}`}><Button variant="outline"><MessageSquare className="h-4 w-4" /> Chat about this idea</Button></Link>
              <IdeaActions ideaId={idea.id} status={idea.status} variant="start" />
            </>
          )}
        </CardContent>
      </Card>

      {/* Sections at a glance */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {SECTION_ORDER.map((t) => {
          const sec = sections[t];
          return (
            <Link key={t} href={`${base}?tab=${t}`} className="rounded-lg border p-3 hover:bg-accent transition-colors">
              <p className="text-sm font-medium flex items-center justify-between gap-2">
                {SECTION_META[t].short} {sec && <StatusDot section={sec} />}
              </p>
              <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{SECTION_META[t].description}</p>
            </Link>
          );
        })}
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground flex items-center gap-1"><Wallet className="h-3.5 w-3.5" /> Startup cost (from chat)</p>
            <p className="text-xl font-bold mt-1">{idea.startup_cost_rwf != null ? formatCurrency(Number(idea.startup_cost_rwf)) : "—"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground flex items-center gap-1"><TrendingUp className="h-3.5 w-3.5" /> Expected monthly revenue (from chat)</p>
            <p className="text-xl font-bold mt-1">{idea.monthly_revenue_rwf != null ? formatCurrency(Number(idea.monthly_revenue_rwf)) : "—"}</p>
          </CardContent>
        </Card>
      </div>

      {idea.summary && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">The idea</CardTitle></CardHeader>
          <CardContent className="text-sm leading-relaxed whitespace-pre-wrap">{idea.summary}</CardContent>
        </Card>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        {idea.target_customers && (
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Users className="h-4 w-4" /> Customers</CardTitle></CardHeader>
            <CardContent className="text-sm">{idea.target_customers}</CardContent>
          </Card>
        )}
        {idea.revenue_model && (
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Wallet className="h-4 w-4" /> How it makes money</CardTitle></CardHeader>
            <CardContent className="text-sm">{idea.revenue_model}</CardContent>
          </Card>
        )}
        {steps.length > 0 && (
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> Next steps</CardTitle></CardHeader>
            <CardContent>
              <ol className="list-decimal pl-5 space-y-1.5 text-sm">{steps.map((x, i) => <li key={i}>{x}</li>)}</ol>
            </CardContent>
          </Card>
        )}
        {risks.length > 0 && (
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-yellow-600" /> Risks to watch</CardTitle></CardHeader>
            <CardContent>
              <ul className="list-disc pl-5 space-y-1.5 text-sm">{risks.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </CardContent>
          </Card>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        {idea.conversation_id && (
          <Link href={`/dashboard/chat/${idea.conversation_id}`}>
            <Button variant="ghost" size="sm"><MessageSquare className="h-4 w-4" /> Original chat</Button>
          </Link>
        )}
        {idea.location && <span className="text-xs text-muted-foreground flex items-center gap-1"><MapPin className="h-3 w-3" />{idea.location}</span>}
        <div className="flex-1" />
        <IdeaActions ideaId={idea.id} status={idea.status} variant="manage" />
      </div>
    </div>
  );
}
