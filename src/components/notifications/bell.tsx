"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import type { AppNotification } from "@/types/database";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NOTIFICATION_UI } from "@/lib/notifications";
import { toUiLang } from "@/lib/ai/language";
import { NotificationItem } from "./notification-item";

/** Fired by the Notifications page when it changes something, so the bell refreshes. */
export const NOTIFICATIONS_CHANGED = "bizmind:notifications-changed";
export const notifyNotificationsChanged = () => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));

/** Open a notification: mark it read, then go to its page. */
export async function openNotification(n: AppNotification, router: ReturnType<typeof useRouter>) {
  if (!n.read_at) {
    await createClient().from("notifications").update({ read_at: new Date().toISOString() }).eq("id", n.id);
    notifyNotificationsChanged();
  }
  if (n.link) router.push(n.link);
}

/**
 * The bell in the top bar: unread count, the latest 10, live updates (Supabase Realtime),
 * and a fresh check whenever the tab becomes visible again.
 */
export function NotificationBell({ userId, language }: { userId: string; language: string | null | undefined }) {
  const router = useRouter();
  const ui = NOTIFICATION_UI[toUiLang(language)];
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const loading = useRef(false);
  const again = useRef(false);

  const load = useCallback(async () => {
    // A change that arrives while loading is not lost: load once more afterwards.
    if (loading.current) { again.current = true; return; }
    loading.current = true;
    try {
      do {
        again.current = false;
        const supabase = createClient();
        const [{ data }, { count }] = await Promise.all([
          supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(10),
          supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
        ]);
        setItems((data ?? []) as AppNotification[]);
        setUnread(count ?? 0);
      } while (again.current);
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => {
    void load();
    const supabase = createClient();
    let alive = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    // Join the live channel with the user's login token, or the database hides their rows.
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (!alive) return;
      if (data.session) await supabase.realtime.setAuth(data.session.access_token);
      if (!alive) return;
      channel = supabase
        .channel(`notifications:${userId}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, () => void load())
        .subscribe((status) => { if (status === "SUBSCRIBED") void load(); });
    })();
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    const onChanged = () => void load();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(NOTIFICATIONS_CHANGED, onChanged);
    return () => {
      alive = false;
      if (channel) void supabase.removeChannel(channel);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(NOTIFICATIONS_CHANGED, onChanged);
    };
  }, [userId, load]);

  async function markAll() {
    await createClient().from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
    void load();
  }

  return (
    <DropdownMenu open={open} onOpenChange={(o) => { setOpen(o); if (o) void load(); }}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative h-10 w-10" aria-label={unread ? `${ui.title} (${unread})` : ui.title}>
          <Bell className="h-4 w-4" />
          {unread > 0 && (
            <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(24rem,calc(100vw-1rem))] p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="font-semibold">{ui.title}</p>
          {unread > 0 && (
            <button type="button" onClick={markAll} className="min-h-9 rounded px-2 text-xs font-medium text-brand-600 hover:bg-accent">
              {ui.markAll}
            </button>
          )}
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-1">
          {items.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">{ui.empty}</p>
          ) : (
            items.map((n) => (
              <NotificationItem key={n.id} n={n} language={language} compact
                onOpen={(x) => { setOpen(false); void openNotification(x, router); }} />
            ))
          )}
        </div>
        <div className="border-t p-1">
          <Link href="/dashboard/notifications" onClick={() => setOpen(false)}
            className="flex min-h-10 items-center justify-center rounded-md text-sm font-medium hover:bg-accent">
            {ui.seeAll}
          </Link>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
