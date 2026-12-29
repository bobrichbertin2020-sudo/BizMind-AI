import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { completeText, friendlyAiError } from "@/lib/ai/llm";
import { runAi } from "@/lib/ai/router";
import { FALLBACK_TRANSLATOR_PROMPT, fillTemplate, getAiConfig } from "@/lib/ai/config";
import { LANGUAGE_NAMES, UI_LANGS, type UiLang } from "@/lib/ai/language";
import type { Json } from "@/types/database";

export const runtime = "nodejs";
export const maxDuration = 60;

const body = z.object({
  messageId: z.string().uuid(),
  target: z.enum(UI_LANGS as [UiLang, ...UiLang[]]),
});

const MAX_PER_HOUR = 60;

type Translation = { text: string; at: string; model?: string; prompt_version_id?: string | null };

/**
 * Translates one AI answer into Kinyarwanda, English or French.
 * Saved in the message's metadata.translations, so asking again is instant and free.
 * Doesn't count toward the daily AI message limit (that counts chat answers only).
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { messageId, target } = parsed.data;

  // Read through the user's own session: RLS only returns messages from their own chats
  const { data: msg } = await supabase.from("ai_messages").select("id, role, content, metadata").eq("id", messageId).maybeSingle();
  if (!msg || msg.role !== "assistant" || !msg.content.trim()) {
    return NextResponse.json({ error: "Answer not found" }, { status: 404 });
  }
  const meta = (msg.metadata ?? {}) as Record<string, unknown>;
  const saved = (meta.translations ?? {}) as Record<string, Translation>;
  if (saved[target]?.text) return NextResponse.json({ text: saved[target].text, cached: true });

  const { count } = await supabase.from("ai_usage_log").select("id", { count: "exact", head: true })
    .eq("user_id", user.id).eq("task", "translate").gte("created_at", new Date(Date.now() - 3600_000).toISOString());
  if ((count ?? 0) >= MAX_PER_HOUR) {
    return NextResponse.json({ error: "You've translated a lot in the last hour. Please try again a bit later." }, { status: 429 });
  }

  const config = await getAiConfig(supabase, "translator");
  const system = fillTemplate(config.promptContent ?? FALLBACK_TRANSLATOR_PROMPT, { target_language: LANGUAGE_NAMES[target] });

  try {
    const { result, used } = await runAi({
      config,
      tier: "standard",
      task: "translate",
      usage: { client: supabase, userId: user.id },
      call: (spec) => completeText({
        provider: spec.provider,
        model: spec.modelId,
        reasoningEffort: spec.reasoningEffort,
        messages: [{ role: "system", content: system }, { role: "user", content: msg.content }],
        temperature: 0.2,
        maxTokens: 4096,
      }),
    });
    const text = result.trim();
    if (!text) throw new Error("Empty translation");

    // Saved by the server (service role) next to the original answer
    const translations = {
      ...saved,
      [target]: { text, at: new Date().toISOString(), model: used.modelId, prompt_version_id: config.promptVersionId },
    };
    const { error } = await createServiceClient().from("ai_messages")
      .update({ metadata: { ...meta, translations } as Json }).eq("id", msg.id);
    if (error) console.error("[translate] save", error.message); // the user still gets the translation

    return NextResponse.json({ text });
  } catch (e) {
    console.error("[translate]", e);
    return NextResponse.json({ error: friendlyAiError(e) }, { status: 502 });
  }
}
