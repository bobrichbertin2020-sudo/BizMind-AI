"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, Loader2, RefreshCw, RotateCcw, Sparkles, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { SECTION_META, SECTION_ORDER } from "@/lib/idea-sections";
import { restoreSectionVersion } from "@/app/dashboard/ideas/actions";
import type { IdeaSectionType } from "@/types/database";

async function requestSection(ideaId: string, type: IdeaSectionType, instruction?: string) {
  const res = await fetch(`/api/ideas/${ideaId}/sections/${type}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ instruction: instruction || null }),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string; versionNo?: number };
  if (!res.ok) throw new Error(json.error ?? "Something went wrong");
  return json.versionNo ?? 1;
}

/**
 * Fills in every empty section of a newly saved idea, one at a time
 * (the report goes last because it reads the others).
 */
export function AutoGenerate({ ideaId, pending }: { ideaId: string; pending: IdeaSectionType[] }) {
  const router = useRouter();
  const queue = SECTION_ORDER.filter((t) => pending.includes(t));
  const [state, setState] = useState<Record<string, "waiting" | "working" | "done" | "failed">>(
    Object.fromEntries(queue.map((t) => [t, "waiting"]))
  );
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !queue.length) return;
    started.current = true;
    (async () => {
      for (const type of queue) {
        setState((s) => ({ ...s, [type]: "working" }));
        try {
          await requestSection(ideaId, type);
          setState((s) => ({ ...s, [type]: "done" }));
        } catch (e) {
          setState((s) => ({ ...s, [type]: "failed" }));
          toast.error(`${SECTION_META[type].label}: ${(e as Error).message}`);
        }
        router.refresh();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!queue.length) return null;
  const done = Object.values(state).filter((x) => x === "done" || x === "failed").length;
  if (done === queue.length && Object.values(state).every((x) => x === "done")) return null;

  return (
    <Card className="border-brand-200 bg-brand-50/40 dark:bg-brand-950/20">
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Sparkles className="h-4 w-4 text-brand-600" />
          BizMind is preparing this idea ({done}/{queue.length})
        </div>
        <Progress value={(done / queue.length) * 100} className="h-1.5" />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {queue.map((t) => (
            <span key={t} className="flex items-center gap-1">
              {state[t] === "working" && <Loader2 className="h-3 w-3 animate-spin" />}
              {state[t] === "done" && <CheckCircle2 className="h-3 w-3 text-green-600" />}
              {state[t] === "failed" && <XCircle className="h-3 w-3 text-destructive" />}
              {state[t] === "waiting" && <span className="h-3 w-3 rounded-full border" />}
              {SECTION_META[t].label}
            </span>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">You can keep reading while it works. Each part is saved with its own history.</p>
      </CardContent>
    </Card>
  );
}

/** Regenerate a section, optionally with the user's instructions. Creates a new version. */
export function RegenerateButton({ ideaId, type, label = "Regenerate", variant = "outline" }: {
  ideaId: string; type: IdeaSectionType; label?: string; variant?: "outline" | "default";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const v = await requestSection(ideaId, type, instruction.trim());
      toast.success(`${SECTION_META[type].label} saved as version ${v}`);
      setOpen(false);
      setInstruction("");
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="sm" variant={variant} onClick={() => setOpen(true)} disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} {label}
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{label}: {SECTION_META[type].label}</DialogTitle>
            <DialogDescription>
              BizMind writes a new version. The current one stays in History, so you can go back to it any time.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            maxLength={500}
            rows={4}
            placeholder="Optional: what should change? e.g. “My budget is only 300,000 RWF” or “Focus on students in Huye”"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            <Button onClick={run} disabled={busy}>
              {busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Writing…</> : <><Sparkles className="h-4 w-4" /> Create new version</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Restore an old version (copied into a new version). */
export function RestoreButton({ ideaId, versionId, versionNo, backHref }: {
  ideaId: string; versionId: string; versionNo: number; backHref: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={() => {
        if (!window.confirm(`Make version ${versionNo} the current one? It will be saved as a new version; nothing is deleted.`)) return;
        start(async () => {
          const r = await restoreSectionVersion(ideaId, versionId);
          if (!r.ok) return void toast.error(r.error);
          toast.success(`Version ${versionNo} restored`);
          router.push(backHref);
          router.refresh();
        });
      }}
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Restore this version
    </Button>
  );
}
