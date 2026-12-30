"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { RecordDialog } from "@/components/business/record-dialog";
import { deleteCategory, saveCategory } from "@/app/dashboard/finance/actions";

export type CategoryItem = { id: string; name: string; applies_to: "INCOME" | "EXPENSE"; uses: number };
type Editing = { kind: "INCOME" | "EXPENSE"; item: CategoryItem | null } | null;

/** The business's types of money in and money out: add, rename, delete. */
export function CategoriesPanel({ businessId, categories }: { businessId: string; categories: CategoryItem[] }) {
  const [editing, setEditing] = useState<Editing>(null);

  const list = (kind: "INCOME" | "EXPENSE", title: string) => {
    const items = categories.filter((c) => c.applies_to === kind);
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">{title}</p>
          <Button type="button" size="sm" variant="outline" className="h-10 md:h-8" onClick={() => setEditing({ kind, item: null })}>
            <Plus className="h-4 w-4" /> Add
          </Button>
        </div>
        {items.length === 0 ? (
          <p className="text-xs text-muted-foreground">No types yet.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {items.map((c) => (
              <li key={c.id} className="flex items-center gap-1 px-3 py-1">
                <span className="min-w-0 flex-1 truncate text-sm">{c.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{c.uses} used</span>
                <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0 md:h-8 md:w-8" aria-label={`Rename ${c.name}`}
                  onClick={() => setEditing({ kind, item: c })}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <ConfirmAction
                  destructive variant="ghost" size="icon" className="h-10 w-10 shrink-0 text-destructive hover:text-destructive md:h-8 md:w-8"
                  ariaLabel={`Delete ${c.name}`}
                  title={`Delete “${c.name}”?`}
                  description={
                    <p>
                      {c.uses > 0
                        ? <>{c.uses} transaction{c.uses === 1 ? "" : "s"} use this type. They are kept with their amounts and will show as “No type chosen”.</>
                        : "No transaction uses this type."}
                    </p>
                  }
                  confirmLabel="Delete"
                  action={() => deleteCategory(c.id, businessId)}
                >
                  <Trash2 className="h-4 w-4" />
                </ConfirmAction>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  const item = editing?.item ?? null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Types of money in and out</CardTitle>
        <CardDescription>Choose one when you add a transaction, so you can see where your money comes from and where it goes.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2">
        {list("INCOME", "Money in")}
        {list("EXPENSE", "Money out")}
      </CardContent>

      <RecordDialog
        key={item?.id ?? `new-${editing?.kind}`}
        open={editing !== null}
        onOpenChange={(o) => { if (!o) setEditing(null); }}
        title={item ? `Rename “${item.name}”` : editing?.kind === "INCOME" ? "Add a type of money in" : "Add a type of money out"}
        submitLabel={item ? "Save" : "Add"}
        action={saveCategory}
      >
        <input type="hidden" name="business_id" value={businessId} />
        <input type="hidden" name="id" value={item?.id ?? ""} />
        <input type="hidden" name="applies_to" value={editing?.kind ?? "EXPENSE"} />
        <div className="space-y-1.5">
          <Label htmlFor="cat-name">Name</Label>
          <Input id="cat-name" name="name" required minLength={2} maxLength={60} defaultValue={item?.name ?? ""}
            placeholder={editing?.kind === "INCOME" ? "e.g. Catering orders" : "e.g. Packaging"} />
        </div>
      </RecordDialog>
    </Card>
  );
}
