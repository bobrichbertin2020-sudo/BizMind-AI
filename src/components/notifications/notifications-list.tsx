"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bell, Loader2 } from "lucide-react";
import type { AppNotification } from "@/types/database";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { NOTIFICATION_UI } from "@/lib/notifications";
import { toUiLang } from "@/lib/ai/language";
import { cn } from "@/lib/utils";
import { NotificationItem } from "./notification-item";
import { NOTIFICATIONS_CHANGED, notifyNotificationsChanged, openNotification } from "./bell";

const PAGE = 20;

/** Every notification: All / Unread, load more, delete one, delete all read, mark all as read. */
export function NotificationsList({ language }: { language: string }) {
  const router = useRouter();
  const ui = NOTIFICATION_UI[toUiLang(language)];
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [items, setItems] = useState<AppNotification[]>([]);
  const [limit, setLimit] = useState(PAGE);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);

  // Bumped when something changes (here or in the bell) to fetch again
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      let q = createClient().from("notifications").select("*").order("created_at", { ascending: false }).limit(limit + 1);
      if (filter === "unread") q = q.is("read_at", null);
      const { data, error } = await q;
      if (!alive) return;
      if (error) toast.error(error.message);
      const rows = (data ?? []) as AppNotification[];
      setHasMore(rows.length > limit);
      setItems(rows.slice(0, limit));
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [filter, limit, tick]);

  useEffect(() => {
    const onChanged = () => setTick((t) => t + 1);
    window.addEventListener(NOTIFICATIONS_CHANGED, onChanged);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, onChanged);
  }, []);

  async function run(p: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await p;
    if (error) toast.error(error.message);
    notifyNotificationsChanged();
  }

  const hasUnread = items.some((n) => !n.read_at);
  const hasRead = items.some((n) => n.read_at);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">{ui.title}</h1>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!hasUnread}
            onClick={() => run(createClient().from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null))}>
            {ui.markAll}
          </Button>
          <Button variant="outline" size="sm" disabled={!hasRead}
            onClick={() => run(createClient().from("notifications").delete().not("read_at", "is", null))}>
            {ui.deleteRead}
          </Button>
        </div>
      </div>

      <div className="inline-flex rounded-lg border p-1" role="tablist">
        {(["all", "unread"] as const).map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f}
            onClick={() => { setFilter(f); setLimit(PAGE); setLoading(true); }}
            className={cn("min-h-9 rounded-md px-4 text-sm font-medium", filter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent")}>
            {ui[f]}
          </button>
        ))}
      </div>

      <Card>
        <CardContent className="p-1 sm:p-2">
          {loading ? (
            <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center text-muted-foreground">
              <Bell className="h-8 w-8" />
              <p className="text-sm">{filter === "unread" ? ui.emptyUnread : ui.empty}</p>
            </div>
          ) : (
            <div className="divide-y">
              {items.map((n) => (
                <NotificationItem key={n.id} n={n} language={language} deleteLabel={ui.delete}
                  onOpen={(x) => void openNotification(x, router)}
                  onDelete={(x) => run(createClient().from("notifications").delete().eq("id", x.id))} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {hasMore && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => setLimit((l) => l + PAGE)}>{ui.loadMore}</Button>
        </div>
      )}
    </div>
  );
}
