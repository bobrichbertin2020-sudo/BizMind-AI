"use client";

import { AlertTriangle, Clock, CreditCard, Megaphone, Package, ShieldCheck, Sparkles, UserRound, X } from "lucide-react";
import type { AppNotification } from "@/types/database";
import { renderNotification, timeAgo, type NotificationIcon } from "@/lib/notifications";
import { cn } from "@/lib/utils";

const ICONS: Record<NotificationIcon, { icon: React.ElementType; color: string }> = {
  sparkles: { icon: Sparkles, color: "text-brand-600 bg-brand-50 dark:bg-brand-950/40" },
  package: { icon: Package, color: "text-amber-600 bg-amber-50 dark:bg-amber-950/40" },
  clock: { icon: Clock, color: "text-orange-600 bg-orange-50 dark:bg-orange-950/40" },
  megaphone: { icon: Megaphone, color: "text-blue-600 bg-blue-50 dark:bg-blue-950/40" },
  user: { icon: UserRound, color: "text-violet-600 bg-violet-50 dark:bg-violet-950/40" },
  shield: { icon: ShieldCheck, color: "text-green-600 bg-green-50 dark:bg-green-950/40" },
  card: { icon: CreditCard, color: "text-green-600 bg-green-50 dark:bg-green-950/40" },
  alert: { icon: AlertTriangle, color: "text-destructive bg-destructive/10" },
};

/** One notification: icon, title, text, time, unread dot. */
export function NotificationItem({ n, language, onOpen, onDelete, deleteLabel, compact }: {
  n: AppNotification;
  language: string | null | undefined;
  onOpen: (n: AppNotification) => void;
  onDelete?: (n: AppNotification) => void;
  deleteLabel?: string;
  compact?: boolean;
}) {
  const r = renderNotification(n, language);
  const { icon: Icon, color } = ICONS[r.icon];
  const unread = !n.read_at;
  return (
    <div className={cn("group relative flex gap-3 rounded-md px-3 py-3 transition-colors hover:bg-accent", unread && "bg-brand-50/50 dark:bg-brand-950/20")}>
      <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", color)}>
        <Icon className="h-4 w-4" />
      </div>
      <button type="button" onClick={() => onOpen(n)} className="min-w-0 flex-1 text-left after:absolute after:inset-0">
        <p className={cn("text-sm leading-snug", unread ? "font-semibold" : "font-medium")}>{r.title}</p>
        {r.body && <p className={cn("mt-0.5 text-sm text-muted-foreground", compact && "line-clamp-2")}>{r.body}</p>}
        <p className="mt-1 text-xs text-muted-foreground">{timeAgo(n.created_at, language)}</p>
      </button>
      {unread && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-600" aria-label="Unread" />}
      {onDelete && (
        <button
          type="button"
          onClick={() => onDelete(n)}
          aria-label={deleteLabel ?? "Delete"}
          className="relative z-10 -mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
