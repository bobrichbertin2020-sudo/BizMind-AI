import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { requireStaffPage } from "@/lib/admin/auth";
import {
  cancelResearchJob, createSource, expireInsight, queueResearchJob, reviewDocument, runResearchJobsNow, updateSource,
} from "../actions";
import { ActionForm, NativeSelect, SubmitButton } from "@/components/admin/action-form";
import { DeleteInsightButton, DeleteSourceButton, InsightButton } from "@/components/admin/record-actions";
import { EmptyRow, LinkTabs, PageHeader, Pager, StatusBadge } from "@/components/admin/ui";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatRelativeTime, truncate } from "@/lib/utils";
import type { MarketInsight, ResearchDocument, ResearchJob, ResearchSource } from "@/types/database";

export const metadata = { title: "Research & Knowledge" };

const PAGE_SIZE = 25;
const SOURCE_STATUSES = ["PENDING_REVIEW", "ACTIVE", "INACTIVE", "ERROR"];

type JobRow = ResearchJob & { research_sources: { name: string } | null };
type DocRow = ResearchDocument & { research_sources: { name: string } | null };

export default async function AdminResearchPage({ searchParams }: {
  searchParams: Promise<{ tab?: string; filter?: string; page?: string }>;
}) {
  const { supabase } = await requireStaffPage("research.view");
  const sp = await searchParams;
  const tab = ["sources", "jobs", "documents", "insights"].includes(sp.tab ?? "") ? sp.tab! : "sources";
  const page = Math.max(1, parseInt(sp.page ?? "1", 10) || 1);
  const from = (page - 1) * PAGE_SIZE;

  let sources: ResearchSource[] = [];
  let jobs: JobRow[] = [];
  let docs: DocRow[] = [];
  let insights: MarketInsight[] = [];
  let industryOpts: { id: string; name: string }[] = [];
  let cityOpts: { id: string; name: string }[] = [];
  let sourceOpts: { id: string; name: string }[] = [];
  let total = 0;
  let loadError: string | null = null;

  const [{ count: pendingDocs }, { count: pendingSources }] = await Promise.all([
    supabase.from("research_documents").select("id", { count: "exact", head: true })
      .eq("is_approved", false).eq("is_quarantined", false),
    supabase.from("research_sources").select("id", { count: "exact", head: true }).eq("status", "PENDING_REVIEW"),
  ]);

  if (tab === "sources") {
    const { data, error } = await supabase.from("research_sources").select("*").order("created_at", { ascending: false });
    sources = (data ?? []) as ResearchSource[];
    loadError = error?.message ?? null;
  } else if (tab === "jobs") {
    const { data, count, error } = await supabase.from("research_jobs")
      .select("*, research_sources(name)", { count: "exact" })
      .order("created_at", { ascending: false }).range(from, from + PAGE_SIZE - 1);
    jobs = (data ?? []) as unknown as JobRow[];
    total = count ?? 0;
    loadError = error?.message ?? null;
  } else if (tab === "documents") {
    const filter = sp.filter ?? "pending";
    let query = supabase.from("research_documents")
      .select("*, research_sources(name)", { count: "exact" })
      .order("created_at", { ascending: false }).range(from, from + PAGE_SIZE - 1);
    if (filter === "pending") query = query.eq("is_approved", false).eq("is_quarantined", false);
    if (filter === "approved") query = query.eq("is_approved", true);
    if (filter === "quarantined") query = query.eq("is_quarantined", true);
    const { data, count, error } = await query;
    docs = (data ?? []) as unknown as DocRow[];
    total = count ?? 0;
    loadError = error?.message ?? null;
  } else {
    const [{ data, count, error }, ind, cit, src] = await Promise.all([
      supabase.from("market_insights").select("*", { count: "exact" })
        .order("created_at", { ascending: false }).range(from, from + PAGE_SIZE - 1),
      supabase.from("industries").select("id, name").eq("is_active", true).order("name"),
      supabase.from("cities").select("id, name").eq("country_code", "RW").eq("is_active", true).order("name"),
      supabase.from("research_sources").select("id, name").order("name"),
    ]);
    insights = (data ?? []) as MarketInsight[];
    industryOpts = ind.data ?? [];
    cityOpts = cit.data ?? [];
    sourceOpts = src.data ?? [];
    total = count ?? 0;
    loadError = error?.message ?? null;
  }

  return (
    <div className="space-y-6 max-w-7xl">
      <PageHeader
        title="Research & Knowledge"
        description="Control what the AI advisor learns from: approve sources, run crawls, review documents and retire stale market insights."
      />

      <LinkTabs base="/admin/research" current={tab} tabs={[
        { id: "sources", label: "Sources", count: pendingSources ?? 0 },
        { id: "jobs", label: "Jobs" },
        { id: "documents", label: "Documents", count: pendingDocs ?? 0 },
        { id: "insights", label: "Market insights" },
      ]} />

      {loadError && <p className="text-sm text-destructive">Couldn&apos;t load data: {loadError}</p>}

      {tab === "sources" && (
        <>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Add a source</CardTitle>
              <CardDescription>New sources start as &quot;pending review&quot; and are not crawled until set to Active.</CardDescription>
            </CardHeader>
            <CardContent>
              <ActionForm action={createSource} className="grid sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                <div className="space-y-1 lg:col-span-2"><Label className="text-xs">Name</Label>
                  <Input name="name" required placeholder="National Institute of Statistics Rwanda" className="h-9" /></div>
                <div className="space-y-1 lg:col-span-2"><Label className="text-xs">URL</Label>
                  <Input name="url" type="url" required placeholder="https://www.statistics.gov.rw" className="h-9" /></div>
                <div className="space-y-1"><Label className="text-xs">Type</Label>
                  <NativeSelect name="source_type" className="w-full">
                    <option value="web">Web</option><option value="government">Government</option>
                    <option value="pdf">PDF</option><option value="api">API</option><option value="news">News</option>
                  </NativeSelect></div>
                <div className="space-y-1"><Label className="text-xs">Reliability (0–1)</Label>
                  <Input name="reliability_score" type="number" min="0" max="1" step="0.05" defaultValue="0.5" className="h-9" /></div>
                <input type="hidden" name="country_code" value="RW" />
                <div className="lg:col-span-6 flex gap-2">
                  <Button type="reset" size="sm" variant="outline">Clear</Button>
                  <SubmitButton size="sm">Add source</SubmitButton>
                </div>
              </ActionForm>
            </CardContent>
          </Card>

          <Card><CardContent className="p-0">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Source</TableHead><TableHead>Type</TableHead><TableHead>Last crawled</TableHead>
                <TableHead>Status &amp; reliability</TableHead><TableHead className="text-right">Run</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {sources.length === 0 && <EmptyRow colSpan={5}>No research sources yet.</EmptyRow>}
                {sources.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <p className="font-medium">{s.name}</p>
                      <a href={s.url} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:underline inline-flex items-center gap-1">
                        {truncate(s.url, 48)} <ExternalLink className="h-3 w-3" />
                      </a>
                    </TableCell>
                    <TableCell className="text-sm">{s.source_type}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{s.last_crawled_at ? formatRelativeTime(s.last_crawled_at) : "Never"}</TableCell>
                    <TableCell>
                      <ActionForm action={updateSource} className="flex items-center gap-1">
                        <input type="hidden" name="source_id" value={s.id} />
                        <NativeSelect name="status" defaultValue={s.status} className="h-8 text-xs">
                          {SOURCE_STATUSES.map((st) => <option key={st} value={st}>{st.replace("_", " ")}</option>)}
                        </NativeSelect>
                        <Input name="reliability_score" type="number" min="0" max="1" step="0.05"
                          defaultValue={s.reliability_score} className="h-8 w-[72px] text-xs" />
                        <SubmitButton size="sm" variant="outline" className="h-8 px-2 text-xs">Save</SubmitButton>
                      </ActionForm>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                      <ActionForm action={queueResearchJob} className="flex items-center justify-end gap-1">
                        <input type="hidden" name="source_id" value={s.id} />
                        <NativeSelect name="job_type" className="h-8 text-xs" disabled={s.status !== "ACTIVE"}>
                          <option value="crawl">Crawl</option><option value="reindex">Re-index</option>
                          <option value="extract_insights">Extract insights</option>
                        </NativeSelect>
                        <SubmitButton size="sm" className="h-8 px-2 text-xs" disabled={s.status !== "ACTIVE"}>Queue</SubmitButton>
                      </ActionForm>
                      <DeleteSourceButton id={s.id} name={s.name} />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
        </>
      )}

      {tab === "jobs" && (
        <>
        <Card><CardContent className="p-4 flex flex-wrap items-center gap-3 text-sm">
          <p className="flex-1 min-w-[260px] text-muted-foreground">
            The research worker runs queued jobs every night. <b>Crawl</b> reads the source&apos;s pages into documents
            (they stay unused until you approve them under Documents), <b>Reindex</b> refreshes search vectors and
            <b> Extract insights</b> turns approved documents into market insights.
          </p>
          <ActionForm action={runResearchJobsNow}>
            <SubmitButton size="sm" variant="outline">Run queued jobs now</SubmitButton>
          </ActionForm>
        </CardContent></Card>
        <Card><CardContent className="p-0">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Queued</TableHead><TableHead>Source</TableHead><TableHead>Type</TableHead>
              <TableHead>Status</TableHead><TableHead>Finished</TableHead><TableHead>Error</TableHead>
              <TableHead className="text-right" />
            </TableRow></TableHeader>
            <TableBody>
              {jobs.length === 0 && <EmptyRow colSpan={7}>No jobs have run yet.</EmptyRow>}
              {jobs.map((j) => (
                <TableRow key={j.id}>
                  <TableCell className="text-sm whitespace-nowrap">{formatRelativeTime(j.created_at)}</TableCell>
                  <TableCell className="text-sm">{j.research_sources?.name ?? "—"}</TableCell>
                  <TableCell className="font-mono text-xs">{j.job_type}</TableCell>
                  <TableCell><StatusBadge status={j.status} /></TableCell>
                  <TableCell className="text-sm whitespace-nowrap">{j.completed_at ? formatRelativeTime(j.completed_at) : "—"}</TableCell>
                  <TableCell className="text-xs text-destructive max-w-[260px]">{j.error_message ? truncate(j.error_message, 120) : ""}</TableCell>
                  <TableCell className="text-right">
                    {(j.status === "PENDING" || j.status === "RUNNING") && (
                      <ActionForm action={cancelResearchJob} confirm="Cancel this job?">
                        <input type="hidden" name="job_id" value={j.id} />
                        <SubmitButton size="sm" variant="outline" className="h-8 text-xs">Cancel</SubmitButton>
                      </ActionForm>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent></Card>
      </>
      )}

      {tab === "documents" && (
        <>
          <LinkTabsFilter current={sp.filter ?? "pending"} />
          <Card><CardContent className="p-0">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Document</TableHead><TableHead>Source</TableHead><TableHead>Published</TableHead>
                <TableHead>Language</TableHead><TableHead>State</TableHead><TableHead className="text-right">Review</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {docs.length === 0 && <EmptyRow colSpan={6}>Nothing here.</EmptyRow>}
                {docs.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="max-w-[320px]">
                      <p className="font-medium text-sm">{d.title ? truncate(d.title, 80) : "Untitled"}</p>
                      {d.url && <a href={d.url} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:underline">{truncate(d.url, 60)}</a>}
                      {typeof (d.metadata as { excerpt?: unknown })?.excerpt === "string" && (
                        <p className="mt-1 text-xs text-muted-foreground line-clamp-3">{(d.metadata as { excerpt: string }).excerpt}</p>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">{d.research_sources?.name ?? "—"}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{d.published_at ? formatDate(d.published_at) : "—"}</TableCell>
                    <TableCell className="text-sm uppercase">{d.language}</TableCell>
                    <TableCell>
                      <StatusBadge status={d.is_quarantined ? "REJECTED" : d.is_approved ? "APPROVED" : "PENDING"} />
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        {!d.is_approved && (
                          <ActionForm action={reviewDocument}>
                            <input type="hidden" name="document_id" value={d.id} />
                            <input type="hidden" name="decision" value="approve" />
                            <SubmitButton size="sm" className="h-8 text-xs">Approve</SubmitButton>
                          </ActionForm>
                        )}
                        {!d.is_quarantined && (
                          <ActionForm action={reviewDocument} confirm="Quarantine this document? The AI will stop using it.">
                            <input type="hidden" name="document_id" value={d.id} />
                            <input type="hidden" name="decision" value="quarantine" />
                            <SubmitButton size="sm" variant="destructive" className="h-8 text-xs">Quarantine</SubmitButton>
                          </ActionForm>
                        )}
                        {(d.is_approved || d.is_quarantined) && (
                          <ActionForm action={reviewDocument}>
                            <input type="hidden" name="document_id" value={d.id} />
                            <input type="hidden" name="decision" value="reset" />
                            <SubmitButton size="sm" variant="ghost" className="h-8 text-xs">Reset</SubmitButton>
                          </ActionForm>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
        </>
      )}

      {tab === "insights" && (
        <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">Facts here (not expired) show on Explore Markets, with their source.</p>
          <InsightButton industries={industryOpts} cities={cityOpts} sources={sourceOpts} />
        </div>
        <Card><CardContent className="p-0">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Insight</TableHead><TableHead>Type</TableHead><TableHead>Where</TableHead>
              <TableHead className="text-right">Confidence</TableHead><TableHead>Valid until</TableHead>
              <TableHead className="text-right" />
            </TableRow></TableHeader>
            <TableBody>
              {insights.length === 0 && <EmptyRow colSpan={6}>No market insights yet.</EmptyRow>}
              {insights.map((i) => {
                const expired = i.valid_until && new Date(i.valid_until) <= new Date();
                return (
                  <TableRow key={i.id}>
                    <TableCell className="max-w-[380px]">
                      <p className="font-medium text-sm">{i.title}</p>
                      <p className="text-xs text-muted-foreground">{truncate(i.content, 140)}</p>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{i.insight_type}</TableCell>
                    <TableCell className="text-sm">
                      <p>{(i.industry_id && industryOpts.find((o) => o.id === i.industry_id)?.name) || "All industries"}</p>
                      <p className="text-xs text-muted-foreground">{(i.city_id && cityOpts.find((o) => o.id === i.city_id)?.name) || "All of Rwanda"}</p>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{Math.round(Number(i.confidence) * 100)}%</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">
                      {i.valid_until ? formatDate(i.valid_until) : "No expiry"}
                      {expired && <StatusBadge status="INACTIVE" />}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        {!expired && (
                          <ActionForm action={expireInsight} confirm="Expire this insight now?">
                            <input type="hidden" name="insight_id" value={i.id} />
                            <SubmitButton size="sm" variant="outline" className="h-8 text-xs">Expire</SubmitButton>
                          </ActionForm>
                        )}
                        <InsightButton industries={industryOpts} cities={cityOpts} sources={sourceOpts} insight={{
                          id: i.id, title: i.title, content: i.content, insight_type: i.insight_type,
                          confidence: Number(i.confidence), industry_id: i.industry_id, city_id: i.city_id,
                          valid_until: i.valid_until, source_id: i.source_ids?.[0] ?? null,
                        }} />
                        <DeleteInsightButton id={i.id} title={i.title} />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent></Card>
        </>
      )}

      {tab !== "sources" && (
        <Pager base="/admin/research" page={page} pageSize={PAGE_SIZE} total={total}
          params={{ tab, filter: sp.filter }} />
      )}
    </div>
  );
}

function LinkTabsFilter({ current }: { current: string }) {
  const items = [
    { id: "pending", label: "Pending" }, { id: "approved", label: "Approved" },
    { id: "quarantined", label: "Quarantined" }, { id: "all", label: "All" },
  ];
  return (
    <div className="flex gap-3 text-sm">
      {items.map((i) => (
        <Link key={i.id} href={`/admin/research?tab=documents&filter=${i.id}`}
          className={current === i.id ? "font-semibold underline" : "text-muted-foreground hover:underline"}>
          {i.label}
        </Link>
      ))}
    </div>
  );
}
