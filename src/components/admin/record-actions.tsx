"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/admin/action-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { RecordDialog } from "@/components/business/record-dialog";
import { deleteInsight, deleteSource, deleteUser, saveInsight, updateCity, updateIndustry } from "@/app/admin/actions";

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

type Option = { id: string; name: string };
export type InsightFormData = {
  id: string; title: string; content: string; insight_type: string; confidence: number;
  industry_id: string | null; city_id: string | null; valid_until: string | null; source_id: string | null;
};
const INSIGHT_TYPES = [
  ["price", "Prices & costs"], ["demand", "Demand & customers"], ["regulation", "Rules & licences"],
  ["trend", "Trends"], ["other", "Other"],
] as const;

/** Admin → Research: add or edit a market fact (shown on Explore Markets). */
export function InsightButton({ insight, industries, cities, sources }: {
  insight?: InsightFormData; industries: Option[]; cities: Option[]; sources: Option[];
}) {
  const [open, setOpen] = useState(false);
  const k = insight?.id ?? "new";
  const until = insight?.valid_until ? insight.valid_until.slice(0, 10) : "";
  return (
    <>
      {insight ? (
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10 md:h-8 md:w-8" aria-label={`Edit ${insight.title}`} onClick={() => setOpen(true)}>
          <Pencil className="h-4 w-4" />
        </Button>
      ) : (
        <Button type="button" onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> Add market fact</Button>
      )}
      <RecordDialog open={open} onOpenChange={setOpen} title={insight ? "Edit market fact" : "Add market fact"}
        description="Users see this on Explore Markets, with its source." submitLabel={insight ? "Save" : "Add fact"} action={saveInsight}>
        {insight && <input type="hidden" name="insight_id" value={insight.id} />}
        <div className="space-y-1.5">
          <Label htmlFor={`ins-title-${k}`}>Title</Label>
          <Input id={`ins-title-${k}`} name="title" required minLength={3} maxLength={200} defaultValue={insight?.title ?? ""} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`ins-content-${k}`}>The fact</Label>
          <Textarea id={`ins-content-${k}`} name="content" required minLength={10} maxLength={2000} rows={4} defaultValue={insight?.content ?? ""} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`ins-type-${k}`}>Kind</Label>
            <NativeSelect id={`ins-type-${k}`} name="insight_type" className="w-full" defaultValue={insight?.insight_type ?? "demand"}>
              {INSIGHT_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`ins-conf-${k}`}>How sure (%)</Label>
            <Input id={`ins-conf-${k}`} name="confidence" type="number" min={0} max={100} step={1} required
              defaultValue={insight ? Math.round(insight.confidence * 100) : 80} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`ins-ind-${k}`}>Industry</Label>
            <NativeSelect id={`ins-ind-${k}`} name="industry_id" className="w-full" defaultValue={insight?.industry_id ?? ""}>
              <option value="">All industries</option>
              {industries.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`ins-city-${k}`}>City</Label>
            <NativeSelect id={`ins-city-${k}`} name="city_id" className="w-full" defaultValue={insight?.city_id ?? ""}>
              <option value="">All of Rwanda</option>
              {cities.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`ins-src-${k}`}>Source</Label>
            <NativeSelect id={`ins-src-${k}`} name="source_id" className="w-full" required={!insight} defaultValue={insight?.source_id ?? ""}>
              <option value="">{insight ? "Keep current source" : "Choose a source"}</option>
              {sources.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`ins-until-${k}`}>Valid until (empty = no end)</Label>
            <Input id={`ins-until-${k}`} name="valid_until" type="date" defaultValue={until} />
          </div>
        </div>
      </RecordDialog>
    </>
  );
}

/** Admin → Research: delete a market fact. */
export function DeleteInsightButton({ id, title }: { id: string; title: string }) {
  return (
    <ConfirmAction
      destructive variant="ghost" size="icon" className="h-10 w-10 md:h-8 md:w-8 text-destructive hover:text-destructive"
      ariaLabel={`Delete fact ${title}`}
      title="Delete this market fact?"
      description={<p>&quot;{title}&quot; will be removed. Users will no longer see it on Explore Markets.</p>}
      confirmLabel="Delete fact"
      action={() => deleteInsight(id)}
    >
      <Trash2 className="h-4 w-4" />
    </ConfirmAction>
  );
}
