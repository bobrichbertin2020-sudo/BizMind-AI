"use client";

import { Archive, ArchiveRestore, FileDown, FileSpreadsheet, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { deleteBusiness, setBusinessArchived } from "@/app/dashboard/business/actions";

/** Top of a business: download a PDF summary or the Excel data, archive / restore, delete. */
export function BusinessActions({ id, name, status, isOwner }: {
  id: string; name: string; status: string; isOwner: boolean;
}) {
  const archived = status === "INACTIVE";
  const canArchive = isOwner && (status === "ACTIVE" || status === "INACTIVE");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <a href={`/api/export/business/${id}/pdf`} download>
        <Button type="button" variant="outline" size="sm"><FileDown className="h-4 w-4" /> PDF summary</Button>
      </a>
      <a href={`/api/export/business/${id}/xlsx`} download>
        <Button type="button" variant="outline" size="sm"><FileSpreadsheet className="h-4 w-4" /> Excel</Button>
      </a>
      {canArchive && (archived ? (
        <ConfirmAction
          title="Restore this business?"
          description={<p>&quot;{name}&quot; will be active again.</p>}
          confirmLabel="Restore"
          action={() => setBusinessArchived(id, false)}
        >
          <ArchiveRestore className="h-4 w-4" /> Restore
        </ConfirmAction>
      ) : (
        <ConfirmAction
          title="Archive this business?"
          description={<p>&quot;{name}&quot; will be marked as not active (for example if it closed). Nothing is deleted, and you can restore it any time.</p>}
          confirmLabel="Archive"
          action={() => setBusinessArchived(id, true)}
        >
          <Archive className="h-4 w-4" /> Archive
        </ConfirmAction>
      ))}
      {isOwner && (
        <ConfirmAction
          destructive
          title="Delete this business?"
          description={<>
            <p>&quot;{name}&quot; and everything recorded under it (transactions, employees, plans and other records) will be deleted.</p>
            <p className="font-medium text-foreground">This can&apos;t be undone. Download the Excel file first if you want to keep a copy. Your chats and ideas are kept.</p>
          </>}
          typeToConfirm={name}
          confirmLabel="Delete business"
          action={() => deleteBusiness(id)}
          redirectTo="/dashboard/business"
          className="text-destructive hover:text-destructive"
        >
          <Trash2 className="h-4 w-4" /> Delete
        </ConfirmAction>
      )}
    </div>
  );
}
