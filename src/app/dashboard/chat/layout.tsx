import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ChatLayout, type ConversationItem } from "@/components/chat/chat-layout";

export default async function ChatSectionLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { data } = await supabase.from("ai_conversations")
    .select("id, title, updated_at, business_id, idea_id")
    .eq("user_id", user.id).order("updated_at", { ascending: false }).limit(50);

  return (
    <ChatLayout userId={user.id} initial={(data ?? []) as ConversationItem[]}>
      {children}
    </ChatLayout>
  );
}
