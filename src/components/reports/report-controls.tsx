"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/admin/action-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { deleteReportSummary, writeReportSummary } from "@/app/dashboard/reports/actions";

export type ReportPickerItem = { kind: "business" | "idea"; id: string; name: string };

/** Choose the business (and month) or the idea the report is about. */
export function ReportPicker({ items, current, month, months }: {
  items: ReportPickerItem[];
  current: { kind: "business" | "idea"; id: string };
  month: string;
  months: { value: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (kind: string, id: string, m: string) =>
    start(() => router.push(`/dashboard/reports?${kind}=${id}${kind === "business" ? `&month=${m}` : ""}`));
  const businesses = items.filter((i) => i.kind === "business");
  const ideas = items.filter((i) => i.kind === "idea");
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex min-w-0 flex-1 basis-full flex-col gap-1 sm:basis-auto sm:max-w-sm">
        <Label htmlFor="rep-subject" className="text-xs">Report for</Label>
        <NativeSelect id="rep-subject" className="w-full" value={`${current.kind}:${current.id}`}
          onChange={(e) => { const [k, id] = e.target.value.split(":"); go(k, id, month); }}>
          {businesses.length > 0 && (
            <optgroup label="My businesses (monthly report)">
              {businesses.map((b) => <option key={b.id} value={`business:${b.id}`}>{b.name}</option>)}
            </optgroup>
          )}
          {ideas.length > 0 && (
            <optgroup label="My ideas (feasibility report)">
              {ideas.map((i) => <option key={i.id} value={`idea:${i.id}`}>{i.name}</option>)}
            </optgroup>
          )}
        </NativeSelect>
      </div>
      {current.kind === "business" && (
        <div className="flex flex-col gap-1">
          <Label htmlFor="rep-month" className="text-xs">Month</Label>
          <NativeSelect id="rep-month" value={month} onChange={(e) => go("business", current.id, e.target.value)}>
            {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </NativeSelect>
        </div>
      )}
      {pending && <Loader2 className="mb-2.5 h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading" />}
    </div>
  );
}

/** Ask BizMind to write (or write again) the month's summary. */
export function WriteSummaryButton({ businessId, month, again = false, disabled = false }: {
  businessId: string; month: string; again?: boolean; disabled?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Button type="button" size="sm" variant={again ? "outline" : "default"} disabled={pending || disabled}
        onClick={() => {
          setError(null);
          start(async () => {
            const r = await writeReportSummary(businessId, month);
            if (!r.ok) { setError(r.error); return; }
            toast.success(r.message ?? "Summary ready");
            router.refresh();
          });
        }}>
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : again ? <RefreshCw className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
        {pending ? "BizMind is writing…" : again ? "Write again" : "Write a summary with BizMind"}
      </Button>
      {error && <p role="status" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

export function DeleteSummaryButton({ id, businessId }: { id: string; businessId: string }) {
  return (
    <ConfirmAction
      destructive variant="ghost" size="sm" className="h-10 md:h-8 text-destructive hover:text-destructive"
      ariaLabel="Delete this summary"
      title="Delete this summary?"
      description={<p>BizMind&apos;s summary will be deleted. Your numbers and records are not changed.</p>}
      confirmLabel="Delete summary"
      action={() => deleteReportSummary(id, businessId)}
    >
      <Trash2 className="h-4 w-4" /> Delete
    </ConfirmAction>
  );
}
