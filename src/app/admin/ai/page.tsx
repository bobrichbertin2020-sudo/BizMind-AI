import { AlertTriangle, KeyRound } from "lucide-react";
import { requireStaffPage } from "@/lib/admin/auth";
import { can } from "@/lib/admin/permissions";
import {
  activateModelVersion, activatePromptVersion, createModelVersion, createPromptVersion, reviewProposal,
  rollbackRelease, runAiReviewNow,
} from "../actions";
import { ActionForm, NativeSelect, SubmitButton } from "@/components/admin/action-form";
import { EmptyRow, LinkTabs, PageHeader, StatusBadge } from "@/components/admin/ui";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatRelativeTime, truncate } from "@/lib/utils";
import type {
  AiEvaluationRun, AiFeedback, AiModelVersion, AiPromptVersion, AiReleaseHistory, AiUpdateProposal,
} from "@/types/database";
import { Badge } from "@/components/ui/badge";
import { advancedDailyLimit, kigaliDayStart, TASK_LABELS, TASK_TIER, type AiTask } from "@/lib/ai/router";

const TIER_INFO = {
  advanced: { label: "Advanced", use: "Big business analysis: plans, forecasts, market and finance sections, deep-analysis chats." },
  standard: { label: "Standard", use: "Everyday chat and simple tasks. Also used for research search and voice messages." },
} as const;

type EvalItem = {
  question: string; current_answer: string; proposed_answer: string;
  current_score: number; proposed_score: number; reason: string;
};
type EvalResults = { items?: EvalItem[]; current_avg?: number; proposed_avg?: number };

export const metadata = { title: "AI Models & Prompts" };

export default async function AdminAiPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { supabase, profile } = await requireStaffPage("ai.view");
  const { tab: tabRaw } = await searchParams;
  const canManage = can(profile.role, "ai.manage");
  const { count: pendingCount } = await supabase.from("ai_update_proposals")
    .select("id", { count: "exact", head: true }).eq("status", "PENDING");
  const tabs = [
    { id: "models", label: "Model versions" },
    { id: "prompts", label: "Prompt versions" },
    { id: "proposals", label: "Update proposals", count: pendingCount ?? 0 },
    { id: "releases", label: "Release history" },
    ...(canManage ? [{ id: "feedback", label: "User feedback" }] : []),
  ];
  const tab = tabs.some((t) => t.id === tabRaw) ? tabRaw! : "models";

  // Model list is needed by several tabs (names, prompt form)
  const { data: modelData, error: modelError } = await supabase
    .from("ai_model_versions").select("*").order("created_at", { ascending: false });
  const models = (modelData ?? []) as AiModelVersion[];
  const modelName = new Map(models.map((m) => [m.id, `${m.version_name} (${m.model_id})`]));

  let prompts: AiPromptVersion[] = [];
  let proposals: AiUpdateProposal[] = [];
  let releases: AiReleaseHistory[] = [];
  let feedback: AiFeedback[] = [];
  const evalById = new Map<string, AiEvaluationRun>();
  const promptById = new Map<string, Pick<AiPromptVersion, "id" | "name" | "content">>();
  let loadError = modelError?.message ?? null;

  // Usage of the two slots (models tab)
  let usage: { label: string; today: number; week: number }[] = [];
  let backupLastHour = 0;
  if (tab === "models") {
    const today = kigaliDayStart();
    const week = new Date(Date.now() - 7 * 86400_000).toISOString();
    const hourAgo = new Date(Date.now() - 3600_000).toISOString();
    const count = async (since: string, f: (q: ReturnType<typeof base>) => ReturnType<typeof base>) =>
      (await f(base().gte("created_at", since))).count ?? 0;
    const base = () => supabase.from("ai_usage_log").select("id", { count: "exact", head: true });
    const rows: [string, (q: ReturnType<typeof base>) => ReturnType<typeof base>][] = [
      ["Answered by the advanced AI", (q) => q.eq("used_tier", "advanced")],
      ["Answered by the standard AI", (q) => q.eq("used_tier", "standard")],
      ["Backup used (first choice failed)", (q) => q.eq("fell_back", true)],
      ["Daily limit reached (standard used instead)", (q) => q.eq("limited", true)],
      ["Failed (no AI could answer)", (q) => q.is("used_tier", null)],
    ];
    usage = await Promise.all(rows.map(async ([label, f]) => ({ label, today: await count(today, f), week: await count(week, f) })));
    backupLastHour = await count(hourAgo, (q) => q.eq("fell_back", true).eq("requested_tier", "advanced"));
  }

  if (tab === "prompts") {
    const { data, error } = await supabase.from("ai_prompt_versions").select("*")
      .order("prompt_type").order("created_at", { ascending: false });
    prompts = (data ?? []) as AiPromptVersion[];
    loadError ??= error?.message ?? null;
  } else if (tab === "proposals") {
    const { data, error } = await supabase.from("ai_update_proposals").select("*")
      .order("created_at", { ascending: false }).limit(100);
    proposals = (data ?? []) as AiUpdateProposal[];
    loadError ??= error?.message ?? null;
    const evalIds = proposals.map((p) => p.eval_run_id).filter((x): x is string => !!x);
    const promptIds = proposals.flatMap((p) => [
      (p.current_version as { prompt_version_id?: string })?.prompt_version_id,
      (p.proposed_version as { prompt_version_id?: string })?.prompt_version_id,
    ]).filter((x): x is string => !!x);
    const [{ data: evals }, { data: pv }] = await Promise.all([
      evalIds.length ? supabase.from("ai_evaluation_runs").select("*").in("id", evalIds) : Promise.resolve({ data: [] }),
      promptIds.length ? supabase.from("ai_prompt_versions").select("id, name, content").in("id", promptIds) : Promise.resolve({ data: [] }),
    ]);
    for (const e of (evals ?? []) as AiEvaluationRun[]) evalById.set(e.id, e);
    for (const x of (pv ?? []) as Pick<AiPromptVersion, "id" | "name" | "content">[]) promptById.set(x.id, x);
  } else if (tab === "releases") {
    const { data, error } = await supabase.from("ai_release_history").select("*")
      .order("created_at", { ascending: false }).limit(100);
    releases = (data ?? []) as AiReleaseHistory[];
    loadError ??= error?.message ?? null;
    const ids = releases.flatMap((r) => [r.prompt_version_id, r.previous_prompt_version_id]).filter((x): x is string => !!x);
    if (ids.length) {
      const { data: pv } = await supabase.from("ai_prompt_versions").select("id, name, content").in("id", ids);
      for (const x of (pv ?? []) as Pick<AiPromptVersion, "id" | "name" | "content">[]) promptById.set(x.id, x);
    }
  } else if (tab === "feedback") {
    const { data, error } = await supabase.from("ai_feedback").select("*")
      .order("created_at", { ascending: false }).limit(100);
    feedback = (data ?? []) as AiFeedback[];
    loadError ??= error?.message ?? null;
  }

  return (
    <div className="space-y-6 max-w-7xl">
      <PageHeader
        title="AI Models & Prompts"
        description="Every model or prompt change is a new version. Activating a version switches the advisor over and records a release you can roll back to."
      />

      <Alert variant="info">
        <KeyRound className="h-4 w-4" />
        <AlertDescription>
          API keys are not managed here. They live only in server environment variables
          (<code>OPENAI_API_KEY</code> for OpenAI, <code>GEMINI_API_KEY</code> for Gemini), so switching
          provider or model never replaces or exposes a key. Activate a version below to switch provider.
        </AlertDescription>
      </Alert>

      <LinkTabs base="/admin/ai" current={tab} tabs={tabs} />

      {loadError && <p className="text-sm text-destructive">Couldn&apos;t load data: {loadError}</p>}

      {tab === "models" && (
        <>
          {backupLastHour > 0 && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                In the last hour, {backupLastHour} advanced request{backupLastHour === 1 ? "" : "s"} couldn&apos;t reach the
                advanced AI and {backupLastHour === 1 ? "was" : "were"} answered by the standard AI instead. Check the
                provider&apos;s credits and API key (for OpenAI: platform.openai.com → Billing).
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {(["advanced", "standard"] as const).map((tier) => {
              const active = models.find((m) => m.is_active && m.tier === tier);
              return (
                <Card key={tier}>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base flex items-center gap-2">
                      {TIER_INFO[tier].label} slot
                      {active ? <Badge variant="secondary">{active.provider}</Badge> : <Badge variant="outline">empty</Badge>}
                    </CardTitle>
                    <CardDescription>{TIER_INFO[tier].use}</CardDescription>
                  </CardHeader>
                  <CardContent className="text-sm">
                    {active ? (
                      <>
                        <p className="font-medium">{active.version_name}</p>
                        <p className="font-mono text-xs text-muted-foreground">{active.model_id}</p>
                        <p className="text-xs text-muted-foreground mt-1">Live since {active.activated_at ? formatDate(active.activated_at) : "—"}</p>
                      </>
                    ) : (
                      <p className="text-muted-foreground">
                        No active version. {tier === "advanced" ? "Everything uses the standard slot." : "The AI falls back to server settings."}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground mt-3">
                      If this slot fails, the other slot answers automatically.
                      {tier === "advanced" && ` Each user gets ${advancedDailyLimit()} advanced answers a day (AI_ADVANCED_DAILY_LIMIT).`}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Usage</CardTitle>
                <CardDescription>Today (Rwanda time) and the last 7 days.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead /><TableHead className="text-right">Today</TableHead><TableHead className="text-right">7 days</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {usage.map((u) => (
                      <TableRow key={u.label}>
                        <TableCell className="text-sm">{u.label}</TableCell>
                        <TableCell className="text-right tabular-nums">{u.today}</TableCell>
                        <TableCell className="text-right tabular-nums">{u.week}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Which slot handles what</CardTitle>
                <CardDescription>
                  Chat messages asking for plans, forecasts, cash flow, loans, market or competitor analysis, strategy,
                  or with several figures, use the advanced slot. So does the user&apos;s &quot;Deep analysis&quot; switch.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableBody>
                    {(Object.keys(TASK_LABELS) as AiTask[]).map((t) => (
                      <TableRow key={t}>
                        <TableCell className="text-sm">{TASK_LABELS[t]}</TableCell>
                        <TableCell className="text-right">
                          {t === "chat" ? <Badge variant="outline">per message</Badge>
                            : <Badge variant={TASK_TIER[t] === "advanced" ? "default" : "secondary"}>{TIER_INFO[TASK_TIER[t]].label}</Badge>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>

          {canManage && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">New model version</CardTitle>
                <CardDescription>Created inactive. Activate it from the table when you&apos;re ready.</CardDescription>
              </CardHeader>
              <CardContent>
                <ActionForm action={createModelVersion} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1"><Label className="text-xs">Version name</Label>
                    <Input name="version_name" required placeholder="v2.1 — advisor upgrade" className="h-9" /></div>
                  <div className="space-y-1"><Label className="text-xs">Slot</Label>
                    <NativeSelect name="tier" className="w-full">
                      <option value="advanced">Advanced (big analysis)</option><option value="standard">Standard (everyday)</option>
                    </NativeSelect></div>
                  <div className="space-y-1"><Label className="text-xs">Provider</Label>
                    <NativeSelect name="provider" className="w-full">
                      <option value="openai">OpenAI</option><option value="gemini">Google Gemini</option>
                    </NativeSelect></div>
                  <div className="space-y-1"><Label className="text-xs">Chat model ID</Label>
                    <Input name="model_id" required placeholder="gpt-4o-mini" className="h-9" /></div>
                  <div className="space-y-1"><Label className="text-xs">Embedding model</Label>
                    <Input name="embedding_model" defaultValue="text-embedding-3-small" className="h-9" /></div>
                  <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Configuration (JSON, no secrets)</Label>
                    <Textarea name="configuration" rows={3} className="font-mono text-xs"
                      defaultValue={'{\n  "temperature": 0.3,\n  "max_tokens": 1500\n}'} /></div>
                  <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Notes</Label>
                    <Textarea name="notes" rows={3} placeholder="Why this version?" /></div>
                  <div className="lg:col-span-4 flex gap-2">
                    <Button type="reset" size="sm" variant="outline">Clear</Button>
                    <SubmitButton size="sm">Create version</SubmitButton>
                  </div>
                </ActionForm>
              </CardContent>
            </Card>
          )}

          <Card><CardContent className="p-0">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Version</TableHead><TableHead>Slot</TableHead><TableHead>Provider / model</TableHead><TableHead>Embedding</TableHead>
                <TableHead>Config</TableHead><TableHead>Created</TableHead><TableHead>Status</TableHead>
                {canManage && <TableHead className="text-right" />}
              </TableRow></TableHeader>
              <TableBody>
                {models.length === 0 && <EmptyRow colSpan={canManage ? 8 : 7}>No model versions.</EmptyRow>}
                {models.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <p className="font-medium text-sm">{m.version_name}</p>
                      {m.notes && <p className="text-xs text-muted-foreground max-w-[240px]">{truncate(m.notes, 100)}</p>}
                    </TableCell>
                    <TableCell><Badge variant={m.tier === "advanced" ? "default" : "secondary"}>{TIER_INFO[m.tier]?.label ?? m.tier}</Badge></TableCell>
                    <TableCell className="text-sm">{m.provider} · <span className="font-mono text-xs">{m.model_id}</span></TableCell>
                    <TableCell className="font-mono text-xs">{m.embedding_model}</TableCell>
                    <TableCell className="font-mono text-[11px] max-w-[220px] text-muted-foreground">{truncate(JSON.stringify(m.configuration), 80)}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{formatDate(m.created_at)}</TableCell>
                    <TableCell><StatusBadge status={m.is_active ? "ACTIVE" : "INACTIVE"} /></TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        {!m.is_active && (
                          <ActionForm action={activateModelVersion}
                            confirm={`Make ${m.version_name} (${m.model_id}) the live ${TIER_INFO[m.tier]?.label.toLowerCase() ?? m.tier} AI?`}>
                            <input type="hidden" name="version_id" value={m.id} />
                            <SubmitButton size="sm" className="h-8 text-xs">Activate</SubmitButton>
                          </ActionForm>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
        </>
      )}

      {tab === "prompts" && (
        <>
          {canManage && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">New prompt version</CardTitle>
                <CardDescription>
                  To change a prompt, create a new version with the same prompt type, then activate it.
                  Only one version per type is active.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ActionForm action={createPromptVersion} className="grid sm:grid-cols-3 gap-3">
                  <div className="space-y-1"><Label className="text-xs">Name</Label>
                    <Input name="name" required placeholder="Advisor system prompt v3" className="h-9" /></div>
                  <div className="space-y-1"><Label className="text-xs">Prompt type</Label>
                    <Input name="prompt_type" required placeholder="advisor_system" className="h-9" /></div>
                  <div className="space-y-1"><Label className="text-xs">For model (optional)</Label>
                    <NativeSelect name="model_version_id" className="w-full">
                      <option value="">Any model</option>
                      {models.map((m) => <option key={m.id} value={m.id}>{m.version_name}</option>)}
                    </NativeSelect></div>
                  <div className="space-y-1 sm:col-span-3"><Label className="text-xs">Content</Label>
                    <Textarea name="content" rows={8} required className="font-mono text-xs"
                      placeholder="You are BizMind, a business advisor for entrepreneurs in {{country}}..." /></div>
                  <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Variables (comma separated)</Label>
                    <Input name="variables" placeholder="country, business_name, industry" className="h-9" /></div>
                  <div className="sm:col-span-3 flex gap-2">
                    <Button type="reset" size="sm" variant="outline">Clear</Button>
                    <SubmitButton size="sm">Create version</SubmitButton>
                  </div>
                </ActionForm>
              </CardContent>
            </Card>
          )}

          <Card><CardContent className="p-0">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Type</TableHead><TableHead>Name</TableHead><TableHead>Preview</TableHead>
                <TableHead>Model</TableHead><TableHead>Created</TableHead><TableHead>Status</TableHead>
                {canManage && <TableHead className="text-right" />}
              </TableRow></TableHeader>
              <TableBody>
                {prompts.length === 0 && <EmptyRow colSpan={canManage ? 7 : 6}>No prompt versions yet.</EmptyRow>}
                {prompts.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-mono text-xs">{p.prompt_type}</TableCell>
                    <TableCell className="text-sm font-medium">{p.name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-[320px]">
                      <details>
                        <summary className="cursor-pointer">{truncate(p.content, 70)}</summary>
                        <pre className="whitespace-pre-wrap font-mono text-[11px] mt-2 p-2 bg-muted rounded">{p.content}</pre>
                      </details>
                    </TableCell>
                    <TableCell className="text-xs">{p.model_version_id ? modelName.get(p.model_version_id) ?? "—" : "Any"}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{formatDate(p.created_at)}</TableCell>
                    <TableCell><StatusBadge status={p.is_active ? "ACTIVE" : "INACTIVE"} /></TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        {!p.is_active && (
                          <ActionForm action={activatePromptVersion} confirm={`Activate "${p.name}" for ${p.prompt_type}?`}>
                            <input type="hidden" name="version_id" value={p.id} />
                            <SubmitButton size="sm" className="h-8 text-xs">Activate</SubmitButton>
                          </ActionForm>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
        </>
      )}

      {tab === "proposals" && (
        <div className="space-y-3">
          <Card>
            <CardContent className="p-4 flex flex-wrap items-center gap-3 text-sm">
              <p className="flex-1 min-w-[260px] text-muted-foreground">
                Every Monday BizMind reads answers users rated 👎, drafts a better prompt, tests it against the current one on the
                same questions and puts the result here. Nothing changes until you approve it.
              </p>
              {canManage && (
                <ActionForm action={runAiReviewNow} confirm="Run the AI review now? It uses about 12 AI requests.">
                  <SubmitButton size="sm" variant="outline">Run review now</SubmitButton>
                </ActionForm>
              )}
            </CardContent>
          </Card>
          {proposals.length === 0 && (
            <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">
              No update proposals yet. They appear when users rate answers 👎 and the weekly review finds an improvement.
            </CardContent></Card>
          )}
          {proposals.map((p) => {
            const ev = p.eval_run_id ? evalById.get(p.eval_run_id) : undefined;
            const res = (ev?.results ?? {}) as EvalResults;
            const curId = (p.current_version as { prompt_version_id?: string })?.prompt_version_id;
            const propId = (p.proposed_version as { prompt_version_id?: string })?.prompt_version_id;
            const cur = curId ? promptById.get(curId) : undefined;
            const prop = propId ? promptById.get(propId) : undefined;
            const meta = p.current_version as { bad_ratings?: number; good_ratings?: number };
            const better = ev?.passed;
            return (
              <Card key={p.id} className={p.status === "PENDING" ? "border-brand-300" : undefined}>
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-base">{p.title ?? p.proposal_type}</CardTitle>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="font-mono text-[10px]">{p.prompt_type ?? p.proposal_type}</Badge>
                      <StatusBadge status={p.status} />
                    </div>
                  </div>
                  <CardDescription>
                    {p.origin === "manual" ? "Run by an admin" : "Weekly review"} · {formatRelativeTime(p.created_at)}
                    {meta?.bad_ratings != null && <> · based on {meta.bad_ratings} 👎 ({meta.good_ratings ?? 0} 👍 for the current prompt)</>}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 text-sm">
                  {p.summary && <p>{p.summary}</p>}

                  {res.current_avg != null && (
                    <div className="flex flex-wrap items-center gap-4 rounded-md border p-3">
                      <div><p className="text-xs text-muted-foreground">Current prompt</p><p className="text-2xl font-bold tabular-nums">{res.current_avg}/10</p></div>
                      <span className="text-muted-foreground">→</span>
                      <div><p className="text-xs text-muted-foreground">Proposed prompt</p>
                        <p className={`text-2xl font-bold tabular-nums ${better ? "text-green-700" : "text-destructive"}`}>{res.proposed_avg}/10</p></div>
                      <p className="text-xs text-muted-foreground flex-1 min-w-[200px]">
                        {better ? "Scored at least as well as the current prompt" : "Scored lower than the current prompt — approve only if you have a reason"}
                        {" "}on {res.items?.length ?? 0} test questions (judged by AI, answers shown in random order).
                      </p>
                    </div>
                  )}

                  <div className="grid md:grid-cols-2 gap-3">
                    {!!p.improvements?.length && (
                      <div><p className="text-xs font-semibold text-green-700 dark:text-green-400">Improvements</p>
                        <ul className="list-disc pl-5 text-xs space-y-0.5">{p.improvements.map((i) => <li key={i}>{i}</li>)}</ul></div>
                    )}
                    {!!p.risks?.length && (
                      <div><p className="text-xs font-semibold text-destructive">Risks</p>
                        <ul className="list-disc pl-5 text-xs space-y-0.5">{p.risks.map((r) => <li key={r}>{r}</li>)}</ul></div>
                    )}
                  </div>

                  {!!res.items?.length && (
                    <details className="rounded-md border">
                      <summary className="cursor-pointer px-3 py-2 text-xs font-medium">Test answers, side by side ({res.items.length})</summary>
                      <div className="divide-y">
                        {res.items.map((it, i) => (
                          <div key={i} className="p-3 space-y-2">
                            <p className="text-xs font-semibold">Q{i + 1}. {it.question}</p>
                            <div className="grid md:grid-cols-2 gap-3">
                              <div><p className="text-[11px] text-muted-foreground mb-1">Current · {it.current_score}/10</p>
                                <pre className="text-[11px] whitespace-pre-wrap bg-muted rounded p-2 max-h-64 overflow-auto">{it.current_answer}</pre></div>
                              <div><p className="text-[11px] text-muted-foreground mb-1">Proposed · {it.proposed_score}/10</p>
                                <pre className="text-[11px] whitespace-pre-wrap bg-muted rounded p-2 max-h-64 overflow-auto">{it.proposed_answer}</pre></div>
                            </div>
                            {it.reason && <p className="text-[11px] text-muted-foreground">Judge: {it.reason}</p>}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}

                  {(cur || prop) && (
                    <details className="rounded-md border">
                      <summary className="cursor-pointer px-3 py-2 text-xs font-medium">Prompts: current vs proposed</summary>
                      <div className="grid md:grid-cols-2 gap-3 p-3">
                        <div><p className="text-[11px] text-muted-foreground mb-1">{cur?.name ?? "Current"}</p>
                          <pre className="text-[11px] whitespace-pre-wrap bg-muted rounded p-2 max-h-96 overflow-auto">{cur?.content ?? "—"}</pre></div>
                        <div><p className="text-[11px] text-muted-foreground mb-1">{prop?.name ?? "Proposed"}</p>
                          <pre className="text-[11px] whitespace-pre-wrap bg-muted rounded p-2 max-h-96 overflow-auto">{prop?.content ?? "—"}</pre></div>
                      </div>
                    </details>
                  )}

                  {canManage && p.status === "PENDING" && (
                    <div className="flex gap-2">
                      <ActionForm action={reviewProposal} promptReason="Approve: the proposed prompt goes live now. Reason (optional)">
                        <input type="hidden" name="proposal_id" value={p.id} />
                        <input type="hidden" name="decision" value="APPROVED" />
                        <SubmitButton size="sm">Approve &amp; make live</SubmitButton>
                      </ActionForm>
                      <ActionForm action={reviewProposal} promptReason="Reason for rejecting">
                        <input type="hidden" name="proposal_id" value={p.id} />
                        <input type="hidden" name="decision" value="REJECTED" />
                        <SubmitButton size="sm" variant="outline">Reject</SubmitButton>
                      </ActionForm>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {tab === "releases" && (
        <Card><CardContent className="p-0">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Released</TableHead><TableHead>Release</TableHead><TableHead>What changed</TableHead>
              <TableHead>Replaced</TableHead><TableHead>Notes</TableHead><TableHead />
            </TableRow></TableHeader>
            <TableBody>
              {releases.length === 0 && <EmptyRow colSpan={6}>No releases yet. Activating a model or approving a proposal creates one.</EmptyRow>}
              {releases.map((r) => {
                const isPrompt = !!r.prompt_version_id;
                const now = isPrompt ? promptById.get(r.prompt_version_id!)?.name : r.model_version_id ? modelName.get(r.model_version_id) : null;
                const before = isPrompt
                  ? (r.previous_prompt_version_id ? promptById.get(r.previous_prompt_version_id)?.name : null)
                  : (r.previous_version_id ? modelName.get(r.previous_version_id) : null);
                const canRollback = canManage && !r.rolled_back_at && r.rollback_available
                  && (isPrompt ? !!r.previous_prompt_version_id : !!r.previous_version_id);
                return (
                  <TableRow key={r.id}>
                    <TableCell className="text-sm whitespace-nowrap">{formatDate(r.created_at)}</TableCell>
                    <TableCell className="text-sm font-medium">{r.release_name}
                      {r.rolled_back_at && <Badge variant="outline" className="ml-2 text-[10px]">rolled back</Badge>}</TableCell>
                    <TableCell className="text-xs"><span className="text-muted-foreground">{isPrompt ? "Prompt: " : "Model: "}</span>{now ?? "—"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{before ?? "—"}</TableCell>
                    <TableCell className="text-xs max-w-[280px]">{r.notes ?? ""}</TableCell>
                    <TableCell>
                      {canRollback && (
                        <ActionForm action={rollbackRelease} confirm={`Roll back "${r.release_name}"? The version it replaced goes live again.`}>
                          <input type="hidden" name="release_id" value={r.id} />
                          <SubmitButton size="sm" variant="outline">Roll back</SubmitButton>
                        </ActionForm>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}

      {tab === "feedback" && (
        <Card><CardContent className="p-0">
          <Table>
            <TableHeader><TableRow>
              <TableHead>When</TableHead><TableHead>Rating</TableHead><TableHead>Type</TableHead><TableHead>Comment</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {feedback.length === 0 && <EmptyRow colSpan={4}>No feedback yet.</EmptyRow>}
              {feedback.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="text-sm whitespace-nowrap">{formatRelativeTime(f.created_at)}</TableCell>
                  <TableCell className="text-sm">{f.rating == null ? "—" : f.rating >= 4 ? "👍" : f.rating <= 2 ? "👎" : "★".repeat(f.rating)}</TableCell>
                  <TableCell className="text-xs font-mono">{f.feedback_type ?? "—"}</TableCell>
                  <TableCell className="text-sm max-w-[480px]">{f.comment ?? ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}
    </div>
  );
}
