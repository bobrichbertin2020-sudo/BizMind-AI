"use client";

import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { RecordDialog } from "@/components/business/record-dialog";
import { deleteSource, deleteUser, updateCity, updateIndustry } from "@/app/admin/actions";

/** Admin → Users: delete an account (the admin must type the user's email). */
export function DeleteUserButton({ id, email, name, businessCount }: {
  id: string; email: string; name: string | null; businessCount: number;
}) {
  return (
    <ConfirmAction
      destructive variant="outline" className="h-10 md:h-8 text-xs text-destructive hover:text-destructive"
      ariaLabel={`Delete ${email}`}
      title="Delete this account?"
      description={<>
        <p><strong className="text-foreground">{name || email}</strong> ({email}) and all their data will be deleted:
          {businessCount > 0 ? ` ${businessCount} business${businessCount === 1 ? "" : "es"} with their records, ` : " "}
          ideas, chats and notifications.</p>
        <p className="font-medium text-foreground">This can&apos;t be undone. Accounts with payment records can&apos;t be deleted: suspend them instead.</p>
      </>}
      typeToConfirm={email}
      confirmLabel="Delete account"
      action={() => deleteUser(id, email)}
    >
      <Trash2 className="h-3.5 w-3.5" /> Delete
    </ConfirmAction>
  );
}

/** Admin → Research: delete a source (its documents are kept). */
export function DeleteSourceButton({ id, name }: { id: string; name: string }) {
  return (
    <ConfirmAction
      destructive variant="ghost" size="icon" className="h-10 w-10 md:h-8 md:w-8 text-destructive hover:text-destructive"
      ariaLabel={`Delete source ${name}`}
      title="Delete this source?"
      description={<p>&quot;{name}&quot; will be removed from the research sources. Documents already collected from it are kept.</p>}
      confirmLabel="Delete source"
      action={() => deleteSource(id)}
    >
      <Trash2 className="h-4 w-4" />
    </ConfirmAction>
  );
}

/** Admin → Reference data: edit a city's name and district. */
export function EditCityButton({ id, name, district }: { id: string; name: string; district: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="ghost" size="icon" className="h-10 w-10 md:h-8 md:w-8" aria-label={`Edit ${name}`} onClick={() => setOpen(true)}>
        <Pencil className="h-4 w-4" />
      </Button>
      <RecordDialog open={open} onOpenChange={setOpen} title={`Edit ${name}`} submitLabel="Save" action={updateCity}>
        <input type="hidden" name="city_id" value={id} />
        <div className="space-y-1.5">
          <Label htmlFor={`city-name-${id}`}>City name</Label>
          <Input id={`city-name-${id}`} name="name" required minLength={2} maxLength={100} defaultValue={name} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`city-district-${id}`}>District (optional)</Label>
          <Input id={`city-district-${id}`} name="district" maxLength={100} defaultValue={district ?? ""} />
        </div>
      </RecordDialog>
    </>
  );
}

/** Admin → Reference data: edit an industry's name, icon and description. */
export function EditIndustryButton({ id, name, icon, description }: {
  id: string; name: string; icon: string | null; description: string | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="ghost" size="icon" className="h-10 w-10 md:h-8 md:w-8" aria-label={`Edit ${name}`} onClick={() => setOpen(true)}>
        <Pencil className="h-4 w-4" />
      </Button>
      <RecordDialog open={open} onOpenChange={setOpen} title={`Edit ${name}`} submitLabel="Save" action={updateIndustry}>
        <input type="hidden" name="industry_id" value={id} />
        <div className="grid gap-4 sm:grid-cols-[5rem_1fr]">
          <div className="space-y-1.5">
            <Label htmlFor={`ind-icon-${id}`}>Icon</Label>
            <Input id={`ind-icon-${id}`} name="icon" maxLength={8} defaultValue={icon ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`ind-name-${id}`}>Industry name</Label>
            <Input id={`ind-name-${id}`} name="name" required minLength={2} maxLength={100} defaultValue={name} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`ind-desc-${id}`}>Description (optional)</Label>
          <Input id={`ind-desc-${id}`} name="description" maxLength={300} defaultValue={description ?? ""} />
        </div>
      </RecordDialog>
    </>
  );
}
