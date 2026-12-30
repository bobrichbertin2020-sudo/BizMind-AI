"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { History, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/admin/action-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { RecordDialog } from "@/components/business/record-dialog";
import { createPlan, deletePlan, renamePlan, restorePlanVersion } from "@/app/dashboard/plans/actions";

/** "New plan" for one of the user's businesses: start empty or copy an idea's plan. */
export function NewPlanButton({ businesses, ideas, defaultBusiness }: {
  businesses: { id: string; name: string }[];
  ideas: { id: string; title: string }[];
  defaultBusiness?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!businesses.length) return null;
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> New plan for a business</Button>
      <RecordDialog
        open={open}
        onOpenChange={setOpen}
        title="New business plan"
        description="Start from an empty plan, or copy the plan of one of your ideas and change it."
        submitLabel="Create"
        action={async (fd) => { const r = await createPlan(fd); if (r.ok && r.href) router.push(r.href); return r; }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="np-business">Business</Label>
          <NativeSelect id="np-business" name="business_id" defaultValue={defaultBusiness ?? businesses[0].id} className="w-full">
            {businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="np-title">Name of the plan</Label>
          <Input id="np-title" name="title" required minLength={2} maxLength={150} placeholder="e.g. Plan for 2027" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="np-from">Start from</Label>
          <NativeSelect id="np-from" name="from" defaultValue="empty" className="w-full">
            <option value="empty">An empty plan</option>
            {ideas.map((i) => <option key={i.id} value={i.id}>Copy the plan of: {i.title}</option>)}
          </NativeSelect>
        </div>
      </RecordDialog>
    </>
  );
}

export function RenamePlanButton({ id, title }: { id: string; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Pencil className="h-4 w-4" /> Rename</Button>
      <RecordDialog open={open} onOpenChange={setOpen} title="Rename plan" submitLabel="Save" action={renamePlan}>
        <input type="hidden" name="id" value={id} />
        <div className="space-y-1.5">
          <Label htmlFor="rp-title">Name</Label>
          <Input id="rp-title" name="title" required minLength={2} maxLength={150} defaultValue={title} />
        </div>
      </RecordDialog>
    </>
  );
}

export function DeletePlanButton({ id, title, versions }: { id: string; title: string; versions: number }) {
  return (
    <ConfirmAction
      destructive variant="outline" className="text-destructive hover:text-destructive"
      title="Delete this plan?"
      description={<p><strong>{title}</strong> and its {versions} saved version{versions === 1 ? "" : "s"} will be deleted. This can&apos;t be undone. Download the PDF first if you want to keep a copy.</p>}
      typeToConfirm={title}
      confirmLabel="Delete plan"
      action={() => deletePlan(id)}
      redirectTo="/dashboard/plans"
    >
      <Trash2 className="h-4 w-4" /> Delete
    </ConfirmAction>
  );
}

export function RestorePlanButton({ planId, versionId, versionNo }: { planId: string; versionId: string; versionNo: number }) {
  return (
    <ConfirmAction
      title={`Restore version ${versionNo}?`}
      description={<p>Version {versionNo} is saved again as the newest version. Nothing is lost: the current version stays in the history.</p>}
      confirmLabel="Restore"
      action={() => restorePlanVersion(planId, versionId)}
      redirectTo={`/dashboard/plans/${planId}`}
    >
      <History className="h-4 w-4" /> Restore this version
    </ConfirmAction>
  );
}
