import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ChatView } from "@/components/chat/chat-view";
import { buildGreeting } from "@/lib/ai/greeting";

export const metadata = { title: "Chat" };

const UUID = /^[0-9a-f-]{36}$/i;

/** New chat. Optional ?business=<id> or ?idea=<id> to chat about one of them, ?prompt= to prefill. */
export default async function NewChatPage({ searchParams }: {
  searchParams: Promise<{ business?: string; idea?: string; prompt?: string }>;
}) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");
  const sp = await searchParams;

  const [{ data: profile }, bizResult, ideaResult] = await Promise.all([
    supabase.from("profiles").select("full_name, language").eq("id", user.id).single(),
    sp.business && UUID.test(sp.business)
      ? supabase.from("businesses").select("id, name").eq("id", sp.business).maybeSingle()
      : Promise.resolve({ data: null }),
    sp.idea && UUID.test(sp.idea)
      ? supabase.from("business_ideas").select("id, title").eq("id", sp.idea).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const business = bizResult.data as { id: string; name: string } | null;
  const idea = ideaResult.data as { id: string; title: string } | null;
  const greeting = buildGreeting(profile?.full_name ?? null, {
    businessName: business?.name,
    ideaTitle: business ? undefined : idea?.title,
  }, profile?.language);

  return (
    <ChatView
      key={crypto.randomUUID()}
      conversationId={null}
      initialMessages={[]}
      greeting={greeting}
      userName={profile?.full_name ?? null}
      businessId={business?.id ?? null}
      businessName={business?.name ?? null}
      ideaId={business ? null : idea?.id ?? null}
      ideaTitle={business ? null : idea?.title ?? null}
      initialPrompt={sp.prompt?.slice(0, 500)}
    />
  );
}
