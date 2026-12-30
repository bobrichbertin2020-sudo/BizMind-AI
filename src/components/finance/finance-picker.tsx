"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/admin/action-form";
import { PERIOD_LABEL, PERIODS, type Period } from "@/lib/finance/summary";

export type PickerItem = { kind: "business" | "idea"; id: string; name: string };

/** Choose which business or idea the page shows, and (for a business) the period. */
export function FinancePicker({
  items, current, period, path = "/dashboard/finance", label = "Show money for",
  businessGroup = "My businesses (real money)", ideaGroup = "My ideas (planned money)", showPeriod = true,
}: {
  items: PickerItem[];
  current: { kind: "business" | "idea"; id: string };
  period?: Period;
  /** Page to open (Finance by default; Inventory reuses this picker). */
  path?: string;
  label?: string;
  businessGroup?: string;
  ideaGroup?: string;
  showPeriod?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (kind: string, id: string, p: Period = "month") =>
    start(() => router.push(`${path}?${kind}=${id}${kind === "business" && showPeriod ? `&period=${p}` : ""}`));

  const businesses = items.filter((i) => i.kind === "business");
  const ideas = items.filter((i) => i.kind === "idea");

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-sm">
        <Label htmlFor="fin-subject" className="text-xs">{label}</Label>
        <NativeSelect id="fin-subject" className="w-full" value={`${current.kind}:${current.id}`}
          onChange={(e) => { const [k, id] = e.target.value.split(":"); go(k, id, period); }}>
          {businesses.length > 0 && (
            <optgroup label={businessGroup}>
              {businesses.map((b) => <option key={b.id} value={`business:${b.id}`}>{b.name}</option>)}
            </optgroup>
          )}
          {ideas.length > 0 && (
            <optgroup label={ideaGroup}>
              {ideas.map((i) => <option key={i.id} value={`idea:${i.id}`}>{i.name}</option>)}
            </optgroup>
          )}
        </NativeSelect>
      </div>
      {current.kind === "business" && showPeriod && period && (
        <div className="flex flex-col gap-1">
          <Label htmlFor="fin-period" className="text-xs">Period</Label>
          <NativeSelect id="fin-period" value={period} onChange={(e) => go("business", current.id, e.target.value as Period)}>
            {PERIODS.map((p) => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
          </NativeSelect>
        </div>
      )}
      {pending && <Loader2 className="mb-2.5 h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading" />}
    </div>
  );
}
