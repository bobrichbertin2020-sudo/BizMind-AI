"use client";

import { useState } from "react";
import { FileSpreadsheet, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/admin/action-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { RecordDialog } from "./record-dialog";
import { deleteTransaction, saveTransaction } from "@/app/dashboard/business/actions";
import { formatCurrency, formatDate } from "@/lib/utils";

export type TransactionRow = {
  id: string; type: "INCOME" | "EXPENSE" | "TRANSFER"; amount: number;
  transaction_date: string; description: string | null; reference: string | null;
};

const today = () => new Date().toISOString().slice(0, 10);

/** Business → Transactions: money in and out, with add / edit / delete and an Excel download. */
export function TransactionsPanel({ businessId, rows, total }: { businessId: string; rows: TransactionRow[]; total: number }) {
  const [editing, setEditing] = useState<TransactionRow | "new" | null>(null);
  const t = editing && editing !== "new" ? editing : null;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-sm">Transactions</CardTitle>
        <div className="flex flex-wrap gap-2">
          {rows.length > 0 && (
            <a href={`/api/export/business/${businessId}/xlsx`} download>
              <Button type="button" variant="outline" size="sm"><FileSpreadsheet className="h-4 w-4" /> Excel</Button>
            </a>
          )}
          <Button size="sm" onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Add transaction</Button>
        </div>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No transactions yet. Add money you received or spent to see your profit.</p>
        ) : (
          <div className="divide-y">
            {rows.map((r) => (
              <div key={r.id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{r.description || (r.type === "INCOME" ? "Money in" : "Money out")}</p>
                  <p className="text-xs text-muted-foreground">{formatDate(r.transaction_date)}{r.reference ? ` · ${r.reference}` : ""}</p>
                </div>
                <span className={`shrink-0 text-sm font-semibold tabular-nums ${r.type === "INCOME" ? "text-green-600" : "text-red-600"}`}>
                  {r.type === "INCOME" ? "+" : "-"}{formatCurrency(Number(r.amount))}
                </span>
                <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0" aria-label="Edit transaction" onClick={() => setEditing(r)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <ConfirmAction
                  destructive variant="ghost" size="icon" className="h-10 w-10 shrink-0 text-destructive hover:text-destructive"
                  ariaLabel="Delete transaction"
                  title="Delete this transaction?"
                  description={<p>{r.description || "This transaction"} ({formatCurrency(Number(r.amount))}, {formatDate(r.transaction_date)}) will be deleted. This can&apos;t be undone.</p>}
                  confirmLabel="Delete"
                  action={() => deleteTransaction(r.id, businessId)}
                >
                  <Trash2 className="h-4 w-4" />
                </ConfirmAction>
              </div>
            ))}
            {total > rows.length && (
              <p className="pt-3 text-center text-xs text-muted-foreground">
                Showing the latest {rows.length} of {total}. Download Excel to see them all.
              </p>
            )}
          </div>
        )}
      </CardContent>

      <RecordDialog
        key={t?.id ?? "new"}
        open={editing !== null}
        onOpenChange={(o) => { if (!o) setEditing(null); }}
        title={t ? "Edit transaction" : "Add transaction"}
        description="Amounts are in Rwandan francs (RWF)."
        submitLabel={t ? "Save changes" : "Add"}
        action={saveTransaction}
      >
        <input type="hidden" name="business_id" value={businessId} />
        <input type="hidden" name="id" value={t?.id ?? ""} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="tx-type">Type</Label>
            <NativeSelect id="tx-type" name="type" defaultValue={t?.type === "EXPENSE" ? "EXPENSE" : "INCOME"} className="w-full">
              <option value="INCOME">Money in (sale, income)</option>
              <option value="EXPENSE">Money out (cost, expense)</option>
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tx-amount">Amount (RWF)</Label>
            <Input id="tx-amount" name="amount" inputMode="decimal" required placeholder="15000"
              defaultValue={t ? String(Number(t.amount)) : ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tx-date">Date</Label>
            <Input id="tx-date" name="transaction_date" type="date" required defaultValue={t?.transaction_date ?? today()} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tx-ref">Reference (optional)</Label>
            <Input id="tx-ref" name="reference" maxLength={100} placeholder="Receipt no., MoMo ID…" defaultValue={t?.reference ?? ""} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tx-desc">What was it for?</Label>
          <Input id="tx-desc" name="description" maxLength={300} placeholder="e.g. Sold 20 kg of avocados" defaultValue={t?.description ?? ""} />
        </div>
      </RecordDialog>
    </Card>
  );
}
