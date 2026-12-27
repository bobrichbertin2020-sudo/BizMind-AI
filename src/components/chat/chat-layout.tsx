"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { Lightbulb, MessageSquare, Pencil, Plus, Store, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { deleteConversation, renameConversation } from "@/app/dashboard/ideas/actions";
import { CONVERSATIONS_CHANGED, ChatUIContext } from "./chat-context";

export interface ConversationItem {
  id: string;
  title: string | null;
  updated_at: string;
  business_id: string | null;
  idea_id: string | null;
}

function groupLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const days = Math.floor((now.setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "Previous 7 days";
  if (days < 30) return "Previous 30 days";
  return "Older";
}

export function ChatLayout({ userId, initial, children }: {
  userId: string;
  initial: ConversationItem[];
  children: React.ReactNode;
}) {
  const [items, setItems] = useState(initial);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  const reload = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase.from("ai_conversations")
      .select("id, title, updated_at, business_id, idea_id")
      .eq("user_id", userId).order("updated_at", { ascending: false }).limit(50);
    if (data) setItems(data as ConversationItem[]);
  }, [userId]);

  useEffect(() => {
    window.addEventListener(CONVERSATIONS_CHANGED, reload);
    return () => window.removeEventListener(CONVERSATIONS_CHANGED, reload);
  }, [reload]);

  // Close the mobile drawer after navigating
  useEffect(() => setOpen(false), [pathname]);

  async function onRename(item: ConversationItem) {
    const title = window.prompt("Rename chat", item.title ?? "");
    if (!title) return;
    const r = await renameConversation(item.id, title);
    if (!r.ok) return toast.error(r.error);
    reload();
  }

  async function onDelete(item: ConversationItem) {
    if (!window.confirm(`Delete "${item.title ?? "this chat"}"? This can't be undone.`)) return;
    const r = await deleteConversation(item.id);
    if (!r.ok) return toast.error(r.error);
    setItems((xs) => xs.filter((x) => x.id !== item.id));
    if (pathname === `/dashboard/chat/${item.id}`) router.push("/dashboard/chat");
  }

  const groups: { label: string; items: ConversationItem[] }[] = [];
  for (const item of items) {
    const label = groupLabel(item.updated_at);
    const g = groups.find((x) => x.label === label);
    if (g) g.items.push(item);
    else groups.push({ label, items: [item] });
  }

  const list = (
    <div className="flex h-full flex-col">
      <div className="p-3">
        <Link
          href="/dashboard/chat"
          className="flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm font-medium hover:bg-accent transition-colors"
        >
          <Plus className="h-4 w-4" /> New chat
        </Link>
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-4 space-y-4">
        {items.length === 0 && (
          <p className="px-3 text-xs text-muted-foreground">Your chats will appear here.</p>
        )}
        {groups.map((g) => (
          <div key={g.label}>
            {/* Label depends on the viewer's clock/timezone, which can differ from the server's */}
            <p suppressHydrationWarning className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{g.label}</p>
            <div className="space-y-0.5">
              {g.items.map((c) => {
                const active = pathname === `/dashboard/chat/${c.id}`;
                const Icon = c.business_id ? Store : c.idea_id ? Lightbulb : MessageSquare;
                return (
                  <div
                    key={c.id}
                    className={cn(
                      "group flex items-center rounded-md text-sm transition-colors",
                      active ? "bg-accent text-accent-foreground" : "hover:bg-accent/60"
                    )}
                  >
                    <Link href={`/dashboard/chat/${c.id}`} className="flex flex-1 min-w-0 items-center gap-2 px-3 py-2">
                      <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate">{c.title || "New chat"}</span>
                    </Link>
                    <div className={cn("flex pr-1 gap-0.5", active ? "flex" : "hidden group-hover:flex")}>
                      <button onClick={() => onRename(c)} className="p-1 rounded hover:bg-background" aria-label="Rename chat">
                        <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                      </button>
                      <button onClick={() => onDelete(c)} className="p-1 rounded hover:bg-background" aria-label="Delete chat">
                        <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <ChatUIContext.Provider value={{ openHistory: () => setOpen(true) }}>
      <div className="flex h-full min-h-0">
        <aside className="hidden md:block w-64 shrink-0 border-r bg-muted/20">{list}</aside>

        {open && (
          <div className="fixed inset-0 z-40 md:hidden">
            <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
            <aside className="absolute inset-y-0 left-0 w-72 bg-background shadow-xl">
              <button onClick={() => setOpen(false)} className="absolute right-2 top-3 p-1 rounded hover:bg-accent" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
              {list}
            </aside>
          </div>
        )}

        <div className="flex-1 min-w-0 flex flex-col">{children}</div>
      </div>
    </ChatUIContext.Provider>
  );
}
