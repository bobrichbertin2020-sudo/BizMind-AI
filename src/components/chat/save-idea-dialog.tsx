"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { saveIdea } from "@/app/dashboard/ideas/actions";
import { createClient } from "@/lib/supabase/client";
import { getPlanUsage, ideaLimitText, isUnlimited } from "@/lib/billing/limits";
import { Alert, AlertDescription } from "@/components/ui/alert";
import Link from "next/link";
import type { IdeaDraft } from "@/app/api/ideas/extract/route";

type Form = {
  title: string; summary: string; industry_name: string; location: string;
  startup_cost_rwf: string; monthly_revenue_rwf: string;
  target_customers: string; revenue_model: string; next_steps: string; risks: string;
};

const empty: Form = {
  title: "", summary: "", industry_name: "", location: "", startup_cost_rwf: "", monthly_revenue_rwf: "",
  target_customers: "", revenue_model: "", next_steps: "", risks: "",
};

function fromDraft(d: IdeaDraft): Form {
  return {
    title: d.title ?? "",
    summary: d.summary ?? "",
    industry_name: d.industry_name ?? "",
    location: d.location ?? "",
    startup_cost_rwf: d.startup_cost_rwf != null ? String(Math.round(d.startup_cost_rwf)) : "",
    monthly_revenue_rwf: d.monthly_revenue_rwf != null ? String(Math.round(d.monthly_revenue_rwf)) : "",
    target_customers: d.target_customers ?? "",
    revenue_model: d.revenue_model ?? "",
    next_steps: (d.next_steps ?? []).join("\n"),
    risks: (d.risks ?? []).join("\n"),
  };
}

const lines = (s: string) => s.split(/\r?\n/).map((l) => l.replace(/^[-•*\d.)\s]+/, "").trim()).filter(Boolean);
const orNull = (s: string) => (s.trim() ? s.trim() : null);

export function SaveIdeaDialog({ open, onOpenChange, conversationId, onSaved }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversationId: string;
  onSaved: (ideaId: string) => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState<Form>(empty);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [ideasLeft, setIdeasLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setForm(empty);
    setBlocked(null);
    setIdeasLeft(null);
    (async () => {
      // Plan check first: no AI draft if the idea couldn't be saved anyway
      const plan = await getPlanUsage(createClient());
      if (cancelled) return;
      const reason = plan ? ideaLimitText(plan) : null;
      if (reason) { setBlocked(reason); setLoading(false); return; }
      if (plan && !isUnlimited(plan.limits.business_ideas_total)) {
        setIdeasLeft(plan.limits.business_ideas_total - plan.usage.business_ideas_total);
      }
      try {
        const r = await fetch("/api/ideas/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversationId }),
        });
        const json = (await r.json()) as { draft?: IdeaDraft; error?: string; code?: string };
        if (json.code === "plan_limit") { if (!cancelled) setBlocked(json.error ?? "No ideas left on your plan"); return; }
        if (!r.ok || !json.draft) throw new Error(json.error ?? "Couldn't read the idea");
        if (!cancelled) setForm(fromDraft(json.draft));
      } catch (e) {
        if (!cancelled) toast.error(`${(e as Error).message} — you can fill it in yourself.`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, conversationId]);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSave() {
    setSaving(true);
    const r = await saveIdea({
      title: form.title,
      summary: orNull(form.summary),
      industry_name: orNull(form.industry_name),
      location: orNull(form.location),
      startup_cost_rwf: orNull(form.startup_cost_rwf),
      monthly_revenue_rwf: orNull(form.monthly_revenue_rwf),
      target_customers: orNull(form.target_customers),
      revenue_model: orNull(form.revenue_model),
      next_steps: lines(form.next_steps),
      risks: lines(form.risks),
      conversation_id: conversationId,
    });
    setSaving(false);
    if (!r.ok) {
      if (r.code === "plan_limit") { setBlocked(r.error); return; }
      return toast.error(r.error);
    }

    onSaved(r.id!);
    onOpenChange(false);
    toast.success("Idea saved to My Ideas", {
      description: "Open it and BizMind will prepare its market research, plan, money, inventory and report.",
      action: { label: "Open idea", onClick: () => router.push(`/dashboard/ideas/${r.id}`) },
      duration: 10000,
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-brand-600" /> Save this idea</DialogTitle>
          <DialogDescription>
            BizMind filled this in from your chat. Check it, change anything you like, then save.
          </DialogDescription>
        </DialogHeader>

        {blocked ? (
          <Alert variant="warning">
            <AlertDescription className="space-y-3">
              <p>{blocked}</p>
              <p className="text-xs">Your saved ideas stay in My Ideas, and you can keep chatting with BizMind.</p>
              <Link href="/dashboard/subscription" onClick={() => onOpenChange(false)}
                className="inline-block py-1 font-medium underline underline-offset-4">See plans →</Link>
            </AlertDescription>
          </Alert>
        ) : loading ? (
          <div className="flex flex-col items-center gap-3 py-12 text-sm text-muted-foreground">
            <Loader2 className="h-6 w-6 animate-spin" /> Reading your chat…
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Business name</Label>
              <Input value={form.title} onChange={set("title")} placeholder="e.g. Kimironko Fresh Juice" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Summary</Label>
              <Textarea rows={3} value={form.summary} onChange={set("summary")} />
            </div>
            <div className="space-y-1.5">
              <Label>Industry</Label>
              <Input value={form.industry_name} onChange={set("industry_name")} placeholder="Food & Beverage" />
            </div>
            <div className="space-y-1.5">
              <Label>Location</Label>
              <Input value={form.location} onChange={set("location")} placeholder="Kigali, Gasabo" />
            </div>
            <div className="space-y-1.5">
              <Label>Startup cost (RWF)</Label>
              <Input inputMode="numeric" value={form.startup_cost_rwf} onChange={set("startup_cost_rwf")} placeholder="500000" />
            </div>
            <div className="space-y-1.5">
              <Label>Expected monthly revenue (RWF)</Label>
              <Input inputMode="numeric" value={form.monthly_revenue_rwf} onChange={set("monthly_revenue_rwf")} placeholder="300000" />
            </div>
            <div className="space-y-1.5">
              <Label>Target customers</Label>
              <Textarea rows={2} value={form.target_customers} onChange={set("target_customers")} />
            </div>
            <div className="space-y-1.5">
              <Label>How it makes money</Label>
              <Textarea rows={2} value={form.revenue_model} onChange={set("revenue_model")} />
            </div>
            <div className="space-y-1.5">
              <Label>Next steps <span className="text-muted-foreground font-normal">(one per line)</span></Label>
              <Textarea rows={5} value={form.next_steps} onChange={set("next_steps")} />
            </div>
            <div className="space-y-1.5">
              <Label>Risks <span className="text-muted-foreground font-normal">(one per line)</span></Label>
              <Textarea rows={5} value={form.risks} onChange={set("risks")} />
            </div>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          {ideasLeft !== null && !blocked && (
            <p className="text-xs text-muted-foreground sm:mr-auto sm:self-center">
              {ideasLeft === 1 ? "This is the last business idea on your plan." : `${ideasLeft} business ideas left on your plan.`}
            </p>
          )}
          <Button onClick={onSave} disabled={!!blocked || loading || saving || form.title.trim().length < 2}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save idea
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
