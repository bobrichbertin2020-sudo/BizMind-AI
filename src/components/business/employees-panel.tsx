"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/admin/action-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { RecordDialog } from "./record-dialog";
import { deleteEmployee, saveEmployee } from "@/app/dashboard/business/actions";
import { formatCurrency } from "@/lib/utils";

export type EmployeeRow = {
  id: string; full_name: string; position: string | null; phone: string | null; email: string | null;
  salary: number | null; hire_date: string | null; is_active: boolean;
};

/** Business → Employees: the team, with add / edit / remove. */
export function EmployeesPanel({ businessId, rows }: { businessId: string; rows: EmployeeRow[] }) {
  const [editing, setEditing] = useState<EmployeeRow | "new" | null>(null);
  const e = editing && editing !== "new" ? editing : null;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-sm">Team members</CardTitle>
        <Button size="sm" onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Add employee</Button>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No employees added yet.</p>
        ) : (
          <div className="divide-y">
            {rows.map((r) => (
              <div key={r.id} className="flex items-center gap-3 py-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
                  {r.full_name.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {r.full_name}
                    {!r.is_active && <Badge variant="secondary">Left</Badge>}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[r.position || "Staff", r.salary != null ? `${formatCurrency(Number(r.salary))} / month` : null, r.phone].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0" aria-label={`Edit ${r.full_name}`} onClick={() => setEditing(r)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <ConfirmAction
                  destructive variant="ghost" size="icon" className="h-10 w-10 shrink-0 text-destructive hover:text-destructive"
                  ariaLabel={`Remove ${r.full_name}`}
                  title={`Remove ${r.full_name}?`}
                  description={<>
                    <p>Their details will be deleted. This can&apos;t be undone.</p>
                    <p>If they just stopped working here, press Edit and choose <strong>Left the business</strong> instead, to keep their record.</p>
                  </>}
                  confirmLabel="Remove"
                  action={() => deleteEmployee(r.id, businessId)}
                >
                  <Trash2 className="h-4 w-4" />
                </ConfirmAction>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <RecordDialog
        key={e?.id ?? "new"}
        open={editing !== null}
        onOpenChange={(o) => { if (!o) setEditing(null); }}
        title={e ? `Edit ${e.full_name}` : "Add employee"}
        submitLabel={e ? "Save changes" : "Add"}
        action={saveEmployee}
      >
        <input type="hidden" name="business_id" value={businessId} />
        <input type="hidden" name="id" value={e?.id ?? ""} />
        <div className="space-y-1.5">
          <Label htmlFor="emp-name">Full name</Label>
          <Input id="emp-name" name="full_name" required minLength={2} maxLength={150} defaultValue={e?.full_name ?? ""} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="emp-position">Job</Label>
            <Input id="emp-position" name="position" maxLength={100} placeholder="e.g. Cashier" defaultValue={e?.position ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="emp-salary">Monthly pay (RWF, optional)</Label>
            <Input id="emp-salary" name="salary" inputMode="decimal" placeholder="80000"
              defaultValue={e?.salary != null ? String(Number(e.salary)) : ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="emp-phone">Phone (optional)</Label>
            <Input id="emp-phone" name="phone" type="tel" maxLength={30} placeholder="07…" defaultValue={e?.phone ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="emp-email">Email (optional)</Label>
            <Input id="emp-email" name="email" type="email" maxLength={200} defaultValue={e?.email ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="emp-hire">Started on (optional)</Label>
            <Input id="emp-hire" name="hire_date" type="date" defaultValue={e?.hire_date ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="emp-active">Status</Label>
            <NativeSelect id="emp-active" name="is_active" defaultValue={e && !e.is_active ? "false" : "true"} className="w-full">
              <option value="true">Works here</option>
              <option value="false">Left the business</option>
            </NativeSelect>
          </div>
        </div>
      </RecordDialog>
    </Card>
  );
}
