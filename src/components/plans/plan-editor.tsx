"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { savePlan } from "@/app/dashboard/plans/actions";
import { PLAN_LIMITS } from "@/lib/plans";
import type { PlanContent } from "@/lib/idea-sections";

type Milestone = { key: number; when: string; what: string };

/** Edit every part of a plan. Saving makes a new version; older versions stay in the history. */
export function PlanEditor({ kind, id, initial, cancelHref }: {
  kind: "idea" | "business"; id: string; initial: PlanContent; cancelHref: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [milestones, setMilestones] = useState<Milestone[]>(() =>
    (initial.milestones.length ? initial.milestones : [{ when: "", what: "" }]).map((m, i) => ({ key: i, ...m })));

  function submit(fd: FormData) {
    setError(null);
    start(async () => {
      const r = await savePlan(fd);
      if (!r.ok) { setError(r.error); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
      toast.success(r.message ?? "Saved");
      setDirty(false);
      router.push(r.href ?? cancelHref);
      router.refresh();
    });
  }

  const area = (name: keyof PlanContent, label: string, help: string, value: string, rows = 4) => (
    <div className="space-y-1.5">
      <Label htmlFor={`plan-${name}`}>{label}</Label>
      <Textarea id={`plan-${name}`} name={name} rows={rows} maxLength={PLAN_LIMITS.text} defaultValue={value} />
      <p className="text-xs text-muted-foreground">{help}</p>
    </div>
  );
  const list = (name: keyof PlanContent, label: string, help: string, items: string[]) => (
    <div className="space-y-1.5">
      <Label htmlFor={`plan-${name}`}>{label}</Label>
      <Textarea id={`plan-${name}`} name={name} rows={Math.min(10, Math.max(4, items.length + 1))} defaultValue={items.join("\n")} />
      <p className="text-xs text-muted-foreground">{help} One per line, up to {PLAN_LIMITS.listItems}.</p>
    </div>
  );

  return (
    // onSubmit (not action=): React resets a form after an action, which would wipe the text after an error
    <form onSubmit={(e) => { e.preventDefault(); if (!pending) submit(new FormData(e.currentTarget)); }} onChange={() => setDirty(true)} className="space-y-4">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

      <Card>
        <CardHeader><CardTitle className="text-base">The idea</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {area("executive_summary", "Summary", "In a few sentences: what the business does, for whom, and why it will work.", initial.executive_summary, 5)}
          <div className="grid gap-4 md:grid-cols-2">
            {area("problem", "The problem", "What problem do your customers have?", initial.problem)}
            {area("solution", "The solution", "How does your business solve it?", initial.solution)}
          </div>
          {area("value_proposition", "Why customers will choose you", "Price, quality, location, service… what makes you better than others?", initial.value_proposition, 3)}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">How it will run</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {list("marketing", "Marketing", "How customers will hear about you.", initial.marketing)}
            {list("operations", "Daily operations", "What happens every day to run the business.", initial.operations)}
          </div>
          {area("team", "Team", "Who works in the business and what they do.", initial.team, 3)}
          {list("legal_steps", "Registration & legal steps (Rwanda)", "e.g. register with RDB, get a trading licence, register for tax with RRA.", initial.legal_steps)}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Milestones</CardTitle>
          <CardDescription>Important steps and when you plan to reach them.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {milestones.map((m, i) => (
            <div key={m.key} className="flex items-start gap-2">
              <div className="grid flex-1 gap-2 sm:grid-cols-[180px_1fr]">
                <Input name="milestone_when" aria-label={`Milestone ${i + 1}: when`} placeholder="e.g. Month 1" maxLength={PLAN_LIMITS.when} defaultValue={m.when} />
                <Input name="milestone_what" aria-label={`Milestone ${i + 1}: what`} placeholder="e.g. Open the shop" maxLength={PLAN_LIMITS.what} defaultValue={m.what} />
              </div>
              <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0" aria-label={`Remove milestone ${i + 1}`}
                onClick={() => { setMilestones((list) => list.filter((x) => x.key !== m.key)); setDirty(true); }}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
          {milestones.length < PLAN_LIMITS.milestones && (
            <Button type="button" variant="outline" size="sm"
              onClick={() => setMilestones((list) => [...list, { key: Math.max(-1, ...list.map((x) => x.key)) + 1, when: "", what: "" }])}>
              <Plus className="h-4 w-4" /> Add a milestone
            </Button>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-4 p-4">
          <div className="space-y-1.5">
            <Label htmlFor="plan-note">What did you change? (optional)</Label>
            <Input id="plan-note" name="note" maxLength={300} placeholder="e.g. Updated the marketing plan" />
            <p className="text-xs text-muted-foreground">Shown in the version history, so you can find this version later.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save as a new version
            </Button>
            <Link href={cancelHref} onClick={(e) => { if (dirty && !confirm("Leave without saving your changes?")) e.preventDefault(); }}>
              <Button type="button" variant="outline" disabled={pending}>Cancel</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
