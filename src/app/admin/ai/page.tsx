import { KeyRound } from "lucide-react";
import { requireStaffPage } from "@/lib/admin/auth";
import { can } from "@/lib/admin/permissions";
import {
  activateModelVersion, activatePromptVersion, createModelVersion, createPromptVersion, reviewProposal,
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
  AiFeedback, AiModelVersion, AiPromptVersion, AiReleaseHistory, AiUpdateProposal,
} from "@/types/database";

export const metadata = { title: "AI Models & Prompts" };

export default async function AdminAiPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { supabase, profile } = await requireStaffPage("ai.view");
  const { tab: tabRaw } = await searchParams;
  const canManage = can(profile.role, "ai.manage");
  const tabs = [
    { id: "models", label: "Model versions" },
    { id: "prompts", label: "Prompt versions" },
    { id: "proposals", label: "Update proposals" },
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
  let loadError = modelError?.message ?? null;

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
  } else if (tab === "releases") {
    const { data, error } = await supabase.from("ai_release_history").select("*")
      .order("created_at", { ascending: false }).limit(100);
    releases = (data ?? []) as AiReleaseHistory[];
    loadError ??= error?.message ?? null;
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
                <TableHead>Version</TableHead><TableHead>Provider / model</TableHead><TableHead>Embedding</TableHead>
                <TableHead>Config</TableHead><TableHead>Created</TableHead><TableHead>Status</TableHead>
                {canManage && <TableHead className="text-right" />}
              </TableRow></TableHeader>
              <TableBody>
                {models.length === 0 && <EmptyRow colSpan={canManage ? 7 : 6}>No model versions.</EmptyRow>}
                {models.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <p className="font-medium text-sm">{m.version_name}</p>
                      {m.notes && <p className="text-xs text-muted-foreground max-w-[240px]">{truncate(m.notes, 100)}</p>}
                    </TableCell>
                    <TableCell className="text-sm">{m.provider} · <span className="font-mono text-xs">{m.model_id}</span></TableCell>
                    <TableCell className="font-mono text-xs">{m.embedding_model}</TableCell>
                    <TableCell className="font-mono text-[11px] max-w-[220px] text-muted-foreground">{truncate(JSON.stringify(m.configuration), 80)}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{formatDate(m.created_at)}</TableCell>
                    <TableCell><StatusBadge status={m.is_active ? "ACTIVE" : "INACTIVE"} /></TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        {!m.is_active && (
                          <ActionForm action={activateModelVersion}
                            confirm={`Switch the live advisor to ${m.version_name} (${m.model_id})?`}>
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
          {proposals.length === 0 && (
            <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">
              No update proposals. Proposals are created by the evaluation pipeline when it finds a better model or prompt.
            </CardContent></Card>
          )}
          {proposals.map((p) => (
            <Card key={p.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm font-mono">{p.proposal_type}</CardTitle>
                  <StatusBadge status={p.status} />
                </div>
                <CardDescription>{formatRelativeTime(p.created_at)}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="grid md:grid-cols-2 gap-3">
                  <div><p className="text-xs font-semibold text-muted-foreground mb-1">Current</p>
                    <pre className="text-[11px] bg-muted rounded p-2 overflow-auto">{JSON.stringify(p.current_version, null, 2)}</pre></div>
                  <div><p className="text-xs font-semibold text-muted-foreground mb-1">Proposed</p>
                    <pre className="text-[11px] bg-muted rounded p-2 overflow-auto">{JSON.stringify(p.proposed_version, null, 2)}</pre></div>
                </div>
                {!!p.improvements?.length && (
                  <div><p className="text-xs font-semibold text-green-700 dark:text-green-400">Improvements</p>
                    <ul className="list-disc pl-5 text-xs">{p.improvements.map((i) => <li key={i}>{i}</li>)}</ul></div>
                )}
                {!!p.risks?.length && (
                  <div><p className="text-xs font-semibold text-destructive">Risks</p>
                    <ul className="list-disc pl-5 text-xs">{p.risks.map((r) => <li key={r}>{r}</li>)}</ul></div>
                )}
                {canManage && p.status === "PENDING" && (
                  <div className="flex gap-2">
                    <ActionForm action={reviewProposal} promptReason="Reason for approving (optional)">
                      <input type="hidden" name="proposal_id" value={p.id} />
                      <input type="hidden" name="decision" value="APPROVED" />
                      <SubmitButton size="sm">Approve</SubmitButton>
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
          ))}
        </div>
      )}

      {tab === "releases" && (
        <Card><CardContent className="p-0">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Released</TableHead><TableHead>Release</TableHead><TableHead>Model</TableHead>
              <TableHead>Replaced</TableHead><TableHead>Notes</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {releases.length === 0 && <EmptyRow colSpan={5}>No releases yet. Activating a model version creates one.</EmptyRow>}
              {releases.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="text-sm whitespace-nowrap">{formatDate(r.created_at)}</TableCell>
                  <TableCell className="text-sm font-medium">{r.release_name}</TableCell>
                  <TableCell className="text-xs">{r.model_version_id ? modelName.get(r.model_version_id) ?? "—" : "—"}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.previous_version_id ? modelName.get(r.previous_version_id) ?? "—" : "—"}</TableCell>
                  <TableCell className="text-xs">{r.notes ?? ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {canManage && releases.length > 0 && (
            <p className="text-xs text-muted-foreground p-4 border-t">
              To roll back, open <em>Model versions</em> and activate the previous version — a new release is recorded.
            </p>
          )}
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
                  <TableCell className="text-sm">{f.rating ? "★".repeat(f.rating) + "☆".repeat(5 - f.rating) : "—"}</TableCell>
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
