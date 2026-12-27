"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Loader2, Rocket, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { deleteIdea, setIdeaStatus, startBusinessFromIdea } from "../actions";
import type { IdeaStatus } from "@/types/database";

export function IdeaActions({ ideaId, status, variant }: {
  ideaId: string;
  status: IdeaStatus;
  variant: "start" | "manage";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  if (variant === "start") {
    return (
      <Button
        disabled={pending}
        onClick={() => {
          if (!window.confirm("Great news! We'll create this business in My Businesses so you can start tracking it. Continue?")) return;
          start(async () => {
            const r = await startBusinessFromIdea(ideaId); // redirects on success
            if (r && !r.ok) toast.error(r.error);
          });
        }}
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
        I&apos;ve started this business
      </Button>
    );
  }

  return (
    <div className="flex gap-2">
      {status !== "STARTED" && (
        <Button
          variant="ghost" size="sm" disabled={pending}
          onClick={() => start(async () => {
            const r = await setIdeaStatus(ideaId, status === "ARCHIVED" ? "IDEA" : "ARCHIVED");
            if (!r.ok) return void toast.error(r.error);
            toast.success(status === "ARCHIVED" ? "Idea restored" : "Idea archived");
            router.refresh();
          })}
        >
          {status === "ARCHIVED" ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
          {status === "ARCHIVED" ? "Restore" : "Archive"}
        </Button>
      )}
      <Button
        variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={pending}
        onClick={() => {
          if (!window.confirm("Delete this idea? Your chat will be kept.")) return;
          start(async () => {
            const r = await deleteIdea(ideaId);
            if (!r.ok) return void toast.error(r.error);
            toast.success("Idea deleted");
            router.push("/dashboard/ideas");
          });
        }}
      >
        <Trash2 className="h-4 w-4" /> Delete
      </Button>
    </div>
  );
}
