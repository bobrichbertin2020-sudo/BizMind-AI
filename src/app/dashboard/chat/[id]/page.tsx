import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ChatView, type UIMessage } from "@/components/chat/chat-view";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("ai_conversations").select("title").eq("id", id).maybeSingle();
  return { title: data?.title || "Chat" };
}

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { data: conv } = await supabase.from("ai_conversations")
    .select("id, business_id, idea_id").eq("id", id).maybeSingle();
  if (!conv) notFound();

  const [{ data: profile }, { data: msgs }, bizResult, ideaResult, savedResult] = await Promise.all([
    supabase.from("profiles").select("full_name").eq("id", user.id).single(),
    supabase.from("ai_messages").select("id, role, content, metadata")
      .eq("conversation_id", id).in("role", ["user", "assistant"]).order("created_at").limit(500),
    conv.business_id
      ? supabase.from("businesses").select("name").eq("id", conv.business_id).maybeSingle()
      : Promise.resolve({ data: null }),
    conv.idea_id
      ? supabase.from("business_ideas").select("title, conversation_id").eq("id", conv.idea_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("business_ideas").select("id").eq("conversation_id", id).limit(1).maybeSingle(),
  ]);

  // Ratings the user already gave, so 👍/👎 show their state
  type MsgRow = {
    id: string; role: "user" | "assistant"; content: string;
    metadata: { kind?: string; translations?: Record<string, { text?: string }> } | null;
  };
  const rows = (msgs ?? []) as MsgRow[];
  const answerIds = rows.filter((m) => m.role === "assistant" && m.metadata?.kind !== "greeting").map((m) => m.id);
  const { data: ratings } = answerIds.length
    ? await supabase.from("ai_feedback").select("message_id, rating").eq("user_id", user.id).in("message_id", answerIds)
    : { data: [] };
  const ratingById = new Map((ratings ?? []).map((r) => [r.message_id, r.rating]));
  const initialMessages: UIMessage[] = rows.map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    rateable: m.role === "assistant" && m.metadata?.kind !== "greeting",
    rating: (ratingById.get(m.id) as 1 | 5 | undefined) ?? null,
    translations: Object.fromEntries(
      Object.entries(m.metadata?.translations ?? {}).filter(([, t]) => typeof t?.text === "string").map(([l, t]) => [l, t.text as string])
    ),
  }));

  const business = bizResult.data as { name: string } | null;
  const idea = ideaResult.data as { title: string; conversation_id: string | null } | null;
  // A chat that *created* an idea shows "Idea saved"; a chat *about* an existing idea shows the idea chip.
  const ideaBornHere = idea?.conversation_id === id;

  return (
    <ChatView
      key={id}
      conversationId={id}
      initialMessages={initialMessages}
      greeting=""
      userName={profile?.full_name ?? null}
      businessId={conv.business_id}
      businessName={business?.name ?? null}
      ideaId={ideaBornHere ? null : conv.idea_id}
      ideaTitle={ideaBornHere ? null : idea?.title ?? null}
      savedIdeaId={savedResult.data?.id ?? null}
    />
  );
}
