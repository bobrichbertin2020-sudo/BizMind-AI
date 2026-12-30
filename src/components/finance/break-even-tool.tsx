"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { breakEven, breakEvenSchema } from "@/lib/finance/calc";

const rwf = (n: number) => `${Math.round(n).toLocaleString("en-US")} RWF`;
const clean = (v: string) => v.replace(/[\s,]/g, "") || "0";

/** "How many items must I sell each month to cover my costs?" */
export function BreakEvenTool({ monthlyFixedCosts }: { monthlyFixedCosts: number }) {
  const [v, setV] = useState({ monthlyFixedCosts: String(Math.round(monthlyFixedCosts)), pricePerItem: "", costPerItem: "" });
  const parsed = useMemo(() => breakEvenSchema.safeParse({
    monthlyFixedCosts: clean(v.monthlyFixedCosts), pricePerItem: clean(v.pricePerItem), costPerItem: clean(v.costPerItem),
  }), [v]);
  const r = parsed.success ? breakEven(parsed.data) : null;

  const field = (key: keyof typeof v, label: string, placeholder: string) => (
    <div className="space-y-1">
      <Label htmlFor={`be-${key}`} className="text-xs">{label}</Label>
      <div className="relative">
        <Input id={`be-${key}`} inputMode="decimal" value={v[key]} placeholder={placeholder} className="pr-12"
          onChange={(e) => setV((s) => ({ ...s, [key]: e.target.value }))} />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">RWF</span>
      </div>
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Break-even: how much must I sell?</CardTitle>
        <CardDescription>For one main product: the number of items to sell each month so that sales cover all your costs.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          {field("monthlyFixedCosts", "Fixed costs each month", "200000")}
          {field("pricePerItem", "You sell one item for", "1000")}
          {field("costPerItem", "One item costs you", "600")}
        </div>
        <div aria-live="polite" className="rounded-md bg-muted/60 p-3 text-sm">
          {!parsed.success ? (
            <p className="text-destructive">Enter numbers only (no letters).</p>
          ) : !v.pricePerItem ? (
            <p className="text-muted-foreground">Enter your selling price and cost per item to see the answer.</p>
          ) : r && !r.ok ? (
            <p className="text-destructive">{r.reason}</p>
          ) : r && r.ok ? (
            <div className="space-y-1">
              <p>
                You must sell about <strong className="tabular-nums">{r.itemsPerMonth.toLocaleString("en-US")} items a month</strong>
                {" "}(about <strong className="tabular-nums">{r.itemsPerDay.toLocaleString("en-US")} a day</strong>), that is{" "}
                <strong className="tabular-nums">{rwf(r.salesPerMonth)}</strong> of sales, to cover your costs.
              </p>
              <p className="text-xs text-muted-foreground">
                Each item leaves you {rwf(r.marginPerItem)} after its own cost. Everything you sell above this is profit.
                Days = 26 working days a month.
              </p>
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
