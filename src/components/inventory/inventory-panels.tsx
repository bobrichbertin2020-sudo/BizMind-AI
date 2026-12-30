"use client";

import { useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, ClipboardCheck, Pencil, Phone, Plus, Trash2, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/admin/action-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { RecordDialog } from "@/components/business/record-dialog";
import { deleteItem, deleteSupplier, recordMovement, saveItem, saveSupplier } from "@/app/dashboard/inventory/actions";

export type ItemView = {
  id: string; name: string; unit: string; category: string | null; sku: string | null; description: string | null;
  unit_cost: number; selling_price: number; quantity_in_stock: number; reorder_point: number;
  planned_quantity: number | null; supplier_id: string | null; supplier_name: string | null;
  is_active: boolean; status: "ok" | "low" | "out" | "inactive";
};
export type SupplierView = { id: string; name: string; phone: string | null; email: string | null; address: string | null; notes: string | null };

const q = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
const money = (n: number) => `${Math.round(n).toLocaleString("en-US")} RWF`;
const today = () => new Date().toISOString().slice(0, 10);
const STATUS: Record<ItemView["status"], { label: string; className: string } | null> = {
  ok: null,
  low: { label: "Low stock", className: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200" },
  out: { label: "Out of stock", className: "border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200" },
  inactive: { label: "Not in use", className: "text-muted-foreground" },
};

type Move = { item: ItemView; kind: "in" | "out" | "count" };

/** Inventory → Items: list with stock in / out / count, edit and delete. */
export function ItemsPanel({ businessId, items, suppliers }: { businessId: string; items: ItemView[]; suppliers: SupplierView[] }) {
  const [editing, setEditing] = useState<ItemView | "new" | null>(null);
  const [move, setMove] = useState<Move | null>(null);
  const it = editing && editing !== "new" ? editing : null;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-sm">Items</CardTitle>
        <Button size="sm" onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Add item</Button>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No items yet. Add what you buy and sell (flour, phones, bags of cement…) to always know what you have.
          </p>
        ) : (
          <div className="divide-y">
            {items.map((i) => {
              const st = STATUS[i.status];
              const planned = i.planned_quantity && i.quantity_in_stock === 0 && i.is_active;
              return (
                <div key={i.id} className={`flex flex-col gap-2 py-3 md:flex-row md:items-center ${i.is_active ? "" : "opacity-70"}`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium">{i.name}</p>
                      {st && <Badge variant="outline" className={st.className}>{st.label}</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {[i.category, i.supplier_name ? `From ${i.supplier_name}` : null,
                        i.unit_cost > 0 ? `Buy ${money(i.unit_cost)}` : null, i.selling_price > 0 ? `Sell ${money(i.selling_price)}` : null]
                        .filter(Boolean).join(" · ") || "No prices yet"}
                    </p>
                    {planned && <p className="text-xs text-primary">Your plan: buy {q(i.planned_quantity!)} {i.unit}. Use &quot;In&quot; when you buy it.</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-3 md:w-36 md:justify-end">
                    <div className="text-left md:text-right">
                      <p className="text-sm font-semibold tabular-nums">{q(i.quantity_in_stock)} <span className="font-normal text-muted-foreground">{i.unit}</span></p>
                      {i.reorder_point > 0 && <p className="text-xs text-muted-foreground">Warn at {q(i.reorder_point)}</p>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <Button variant="outline" size="sm" className="h-10 md:h-8" onClick={() => setMove({ item: i, kind: "in" })} aria-label={`Stock in: ${i.name}`}>
                      <ArrowDownToLine className="h-4 w-4" /> In
                    </Button>
                    <Button variant="outline" size="sm" className="h-10 md:h-8" disabled={i.quantity_in_stock <= 0}
                      onClick={() => setMove({ item: i, kind: "out" })} aria-label={`Stock out: ${i.name}`}>
                      <ArrowUpFromLine className="h-4 w-4" /> Out
                    </Button>
                    <Button variant="ghost" size="sm" className="h-10 md:h-8" onClick={() => setMove({ item: i, kind: "count" })} aria-label={`Count: ${i.name}`}>
                      <ClipboardCheck className="h-4 w-4" /> Count
                    </Button>
                    <Button variant="ghost" size="icon" className="h-10 w-10 md:h-8 md:w-8" aria-label={`Edit ${i.name}`} onClick={() => setEditing(i)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <ConfirmAction
                      destructive variant="ghost" size="icon" className="h-10 w-10 md:h-8 md:w-8 text-destructive hover:text-destructive"
                      ariaLabel={`Delete ${i.name}`}
                      title="Delete this item?"
                      description={<p>&quot;{i.name}&quot; and its stock history will be deleted. Money records stay. To keep the history, edit it and choose &quot;No longer in use&quot;.</p>}
                      confirmLabel="Delete item"
                      action={() => deleteItem(i.id, businessId)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </ConfirmAction>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      <RecordDialog
        key={it?.id ?? "new-item"}
        open={editing !== null}
        onOpenChange={(o) => { if (!o) setEditing(null); }}
        title={it ? `Edit ${it.name}` : "Add item"}
        description="Prices are in Rwandan francs (RWF), for one unit."
        submitLabel={it ? "Save changes" : "Add item"}
        action={saveItem}
      >
        <input type="hidden" name="business_id" value={businessId} />
        <input type="hidden" name="id" value={it?.id ?? ""} />
        <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
          <div className="space-y-1.5">
            <Label htmlFor="it-name">Item name</Label>
            <Input id="it-name" name="name" required maxLength={150} placeholder="e.g. Wheat flour" defaultValue={it?.name ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="it-unit">Unit</Label>
            <Input id="it-unit" name="unit" required maxLength={40} placeholder="kg, piece, bag" defaultValue={it?.unit ?? ""} />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="it-cost">Buying price per unit</Label>
            <Input id="it-cost" name="unit_cost" inputMode="decimal" placeholder="1500" defaultValue={it && it.unit_cost ? String(it.unit_cost) : ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="it-price">Selling price per unit</Label>
            <Input id="it-price" name="selling_price" inputMode="decimal" placeholder="2000" defaultValue={it && it.selling_price ? String(it.selling_price) : ""} />
          </div>
          {!it && (
            <div className="space-y-1.5">
              <Label htmlFor="it-qty">How many do you have now?</Label>
              <Input id="it-qty" name="quantity_in_stock" inputMode="decimal" placeholder="0" />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="it-reorder">Warn me when it is at or below</Label>
            <Input id="it-reorder" name="reorder_point" inputMode="decimal" placeholder="e.g. 10" defaultValue={it && it.reorder_point ? String(it.reorder_point) : ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="it-cat">Group (optional)</Label>
            <Input id="it-cat" name="category" maxLength={100} placeholder="e.g. Ingredients" defaultValue={it?.category ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="it-sup">Supplier (optional)</Label>
            <NativeSelect id="it-sup" name="supplier_id" className="w-full" defaultValue={it?.supplier_id ?? ""}>
              <option value="">No supplier</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="it-sku">Code (optional)</Label>
            <Input id="it-sku" name="sku" maxLength={60} placeholder="Barcode or your code" defaultValue={it?.sku ?? ""} />
          </div>
          {it && (
            <div className="space-y-1.5">
              <Label htmlFor="it-active">In use?</Label>
              <NativeSelect id="it-active" name="is_active" className="w-full" defaultValue={it.is_active ? "true" : "false"}>
                <option value="true">Yes, still in use</option>
                <option value="false">No longer in use</option>
              </NativeSelect>
            </div>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="it-desc">Notes (optional)</Label>
          <Input id="it-desc" name="description" maxLength={500} defaultValue={it?.description ?? ""} />
        </div>
        {it && <p className="text-xs text-muted-foreground">To change how many you have, use In, Out or Count, so the history stays right.</p>}
      </RecordDialog>

      {move && <MovementDialog key={`${move.item.id}-${move.kind}`} businessId={businessId} move={move} onClose={() => setMove(null)} />}
    </Card>
  );
}

const MOVE_TEXT = {
  in: { title: "Stock in", desc: "You bought or received more.", qty: "How many came in?", price: "Buying price per unit", money: "Also record the money paid in Money & Finance", submit: "Add stock" },
  out: { title: "Stock out", desc: "You sold or used some.", qty: "How many went out?", price: "Selling price per unit (if sold)", money: "Also record the sale in Money & Finance", submit: "Take out" },
  count: { title: "Count stock", desc: "You counted what is really there. This replaces the amount.", qty: "How many are there now?", price: "", money: "", submit: "Save count" },
} as const;

function MovementDialog({ businessId, move, onClose }: { businessId: string; move: Move; onClose: () => void }) {
  const { item, kind } = move;
  const t = MOVE_TEXT[kind];
  const defaultQty = kind === "in" && item.quantity_in_stock === 0 && item.planned_quantity ? String(item.planned_quantity) : "";
  const defaultPrice = kind === "in" ? item.unit_cost : kind === "out" ? item.selling_price : 0;
  const [qtyText, setQty] = useState(defaultQty);
  const [priceText, setPrice] = useState(defaultPrice ? String(defaultPrice) : "");
  const total = Number(qtyText.replace(/[\s,]/g, "")) * Number(priceText.replace(/[\s,]/g, ""));

  return (
    <RecordDialog
      open onOpenChange={(o) => { if (!o) onClose(); }}
      title={`${t.title}: ${item.name}`}
      description={`${t.desc} Now in stock: ${q(item.quantity_in_stock)} ${item.unit}.`}
      submitLabel={t.submit}
      action={recordMovement}
    >
      <input type="hidden" name="business_id" value={businessId} />
      <input type="hidden" name="item_id" value={item.id} />
      <input type="hidden" name="kind" value={kind} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="mv-qty">{t.qty} ({item.unit})</Label>
          <Input id="mv-qty" name="quantity" inputMode="decimal" required autoFocus placeholder="10" value={qtyText} onChange={(e) => setQty(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mv-date">Date</Label>
          <Input id="mv-date" name="movement_date" type="date" required max={today()} defaultValue={today()} />
        </div>
        {kind !== "count" && (
          <div className="space-y-1.5">
            <Label htmlFor="mv-price">{t.price}</Label>
            <Input id="mv-price" name="unit_cost" inputMode="decimal" placeholder="1500" value={priceText} onChange={(e) => setPrice(e.target.value)} />
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="mv-note">Note (optional)</Label>
          <Input id="mv-note" name="note" maxLength={300} placeholder={kind === "count" ? "e.g. 2 bags were wet" : "e.g. Market day"} />
        </div>
      </div>
      {kind !== "count" && (
        <label className="flex items-start gap-3 rounded-md border p-3 text-sm">
          <input type="checkbox" name="record_money" defaultChecked className="mt-0.5 h-5 w-5 shrink-0 accent-primary" />
          <span>
            {t.money}
            {Number.isFinite(total) && total > 0 && <span className="block text-xs text-muted-foreground">{kind === "in" ? "Money out" : "Money in"}: {money(total)}</span>}
          </span>
        </label>
      )}
    </RecordDialog>
  );
}

/** Inventory → Suppliers: who you buy from. */
export function SuppliersPanel({ businessId, suppliers }: { businessId: string; suppliers: SupplierView[] }) {
  const [editing, setEditing] = useState<SupplierView | "new" | null>(null);
  const s = editing && editing !== "new" ? editing : null;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-sm"><Truck className="h-4 w-4" /> Suppliers</CardTitle>
        <Button size="sm" variant="outline" onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Add supplier</Button>
      </CardHeader>
      <CardContent>
        {suppliers.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No suppliers yet. Add who you buy from, to call them quickly.</p>
        ) : (
          <div className="divide-y">
            {suppliers.map((r) => (
              <div key={r.id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{r.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{[r.email, r.address, r.notes].filter(Boolean).join(" · ") || "No details"}</p>
                </div>
                {r.phone && (
                  <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} className="inline-flex h-10 shrink-0 items-center gap-1 rounded-md px-2 text-sm text-primary hover:underline md:h-8">
                    <Phone className="h-4 w-4" /> {r.phone}
                  </a>
                )}
                <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 md:h-8 md:w-8" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <ConfirmAction
                  destructive variant="ghost" size="icon" className="h-10 w-10 shrink-0 md:h-8 md:w-8 text-destructive hover:text-destructive"
                  ariaLabel={`Delete ${r.name}`}
                  title="Delete this supplier?"
                  description={<p>&quot;{r.name}&quot; will be deleted. Items from this supplier are kept, with no supplier.</p>}
                  confirmLabel="Delete supplier"
                  action={() => deleteSupplier(r.id, businessId)}
                >
                  <Trash2 className="h-4 w-4" />
                </ConfirmAction>
              </div>
            ))}
          </div>
        )}
      </CardContent>
      <RecordDialog
        key={s?.id ?? "new-supplier"}
        open={editing !== null}
        onOpenChange={(o) => { if (!o) setEditing(null); }}
        title={s ? `Edit ${s.name}` : "Add supplier"}
        submitLabel={s ? "Save changes" : "Add supplier"}
        action={saveSupplier}
      >
        <input type="hidden" name="business_id" value={businessId} />
        <input type="hidden" name="id" value={s?.id ?? ""} />
        <div className="space-y-1.5">
          <Label htmlFor="sp-name">Name</Label>
          <Input id="sp-name" name="name" required maxLength={150} placeholder="e.g. Kimironko wholesale" defaultValue={s?.name ?? ""} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="sp-phone">Phone (optional)</Label>
            <Input id="sp-phone" name="phone" type="tel" maxLength={30} placeholder="078..." defaultValue={s?.phone ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sp-email">Email (optional)</Label>
            <Input id="sp-email" name="email" type="email" maxLength={200} defaultValue={s?.email ?? ""} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sp-addr">Where (optional)</Label>
          <Input id="sp-addr" name="address" maxLength={300} placeholder="e.g. Nyabugogo market" defaultValue={s?.address ?? ""} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sp-notes">Notes (optional)</Label>
          <Input id="sp-notes" name="notes" maxLength={500} defaultValue={s?.notes ?? ""} />
        </div>
      </RecordDialog>
    </Card>
  );
}
