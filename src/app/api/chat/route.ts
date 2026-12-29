import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyAiError, type ChatMessage } from "@/lib/ai/llm";
import { classifyChatMessage, logAiUsage, streamAi, tierForUser } from "@/lib/ai/router";
import type { ModelSpec } from "@/lib/ai/config";
import { FALLBACK_ADVISOR_PROMPT, fillTemplate, getAiConfig } from "@/lib/ai/config";
import { buildUserContext } from "@/lib/ai/context";
import { buildKnowledgeContext } from "@/lib/ai/knowledge";
import type { Json } from "@/types/database";
import { atLimit, dailyMessageLimitText, getPlanUsage } from "@/lib/billing/limits";
import { languageHint } from "@/lib/ai/language";

export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.object({
  conversationId: z.string().uuid().nullish(),
  message: z.string().trim().min(1, "Message is empty").max(4000, "Message is too long (max 4000 characters)"),
  greeting: z.string().max(800).nullish(),
  businessId: z.string().uuid().nullish(),
  ideaId: z.string().uuid().nullish(),
  /** Client-chosen id for the reply, so the user can rate it right away */
  assistantMessageId: z.string().uuid().nullish(),
  /** "Deep analysis" switch: always use the advanced slot (within the daily limit) */
  deep: z.boolean().nullish(),
});

const HISTORY_LIMIT = 40;

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });

  const { data: profile } = await supabase.from("profiles").select("full_name, is_suspended, language").eq("id", user.id).single();
  if (!profile || profile.is_suspended) return NextResponse.json({ error: "Account unavailable" }, { status: 403 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  // ---- plan limit: AI messages per day (staff and unlimited plans pass) ----
  const plan = await getPlanUsage(supabase);
  if (plan && atLimit(plan, "ai_messages_per_day")) {
    return NextResponse.json(
      { error: dailyMessageLimitText(plan), code: "plan_limit", limit: "ai_messages_per_day" },
      { status: 429 },
    );
  }

  const { message, greeting } = parsed.data;
  let { conversationId } = parsed.data;
  let businessId = parsed.data.businessId ?? null;
  let ideaId = parsed.data.ideaId ?? null;

  // ---- conversation: create or load (RLS ensures it's the user's own) ----
  if (!conversationId) {
    const { data: conv, error } = await supabase.from("ai_conversations").insert({
      user_id: user.id,
      title: message.length > 60 ? `${message.slice(0, 57)}…` : message,
      business_id: businessId,
      idea_id: ideaId,
    }).select("id").single();
    if (error || !conv) return NextResponse.json({ error: error?.message ?? "Couldn't start chat" }, { status: 500 });
    conversationId = conv.id;

    if (greeting) {
      await supabase.from("ai_messages").insert({
        conversation_id: conversationId, role: "assistant", content: greeting, metadata: { kind: "greeting" },
      });
    }
  } else {
    const { data: conv } = await supabase.from("ai_conversations")
      .select("id, business_id, idea_id").eq("id", conversationId).maybeSingle();
    if (!conv) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    businessId = conv.business_id;
    ideaId = conv.idea_id;
  }

  const { error: insertError } = await supabase.from("ai_messages").insert({
    conversation_id: conversationId, role: "user", content: message,
  });
  if (insertError) return NextResponse.json({ error: insertError.message }, { status: 500 });

  // ---- build the prompt ----
  const [{ data: history }, config, context] = await Promise.all([
    supabase.from("ai_messages").select("role, content")
      .eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(HISTORY_LIMIT),
    getAiConfig(supabase, "advisor_system"),
    buildUserContext(supabase, user.id, { businessId, ideaId }),
  ]);

  // Big analysis → advanced slot (OpenAI), simple question → standard slot (Gemini)
  const wanted = classifyChatMessage(message, { deep: parsed.data.deep ?? false });
  const choice = await tierForUser(supabase, user.id, config, wanted.tier);

  // Approved research passages relevant to this question (empty when none)
  const knowledge = await buildKnowledgeContext(supabase, config, message);
  // Which language to answer in: detected from this message, else the conversation / Settings
  const template = config.promptContent ?? FALLBACK_ADVISOR_PROMPT;
  const hint = languageHint(message, profile.language);
  let system = fillTemplate(template, {
    user_name: profile.full_name || "an entrepreneur",
    language_hint: hint,
    context: knowledge ? `${context}\n\n${knowledge}` : context,
  });
  // Older prompt versions have no {{language_hint}} slot: add the reminder at the end
  if (!/\{\{\s*language_hint\s*\}\}/.test(template)) system += `\n\nLanguage for this reply:\n${hint}`;
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    ...((history ?? []).reverse()
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }))),
  ];

  // ---- stream to the browser; always save the reply, even if the user leaves ----
  const encoder = new TextEncoder();
  const convId = conversationId;
  const startedAt = Date.now();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let full = "";
      let clientGone = false;
      let failed: string | null = null;
      const send = (text: string) => {
        if (clientGone) return;
        try { controller.enqueue(encoder.encode(text)); } catch { clientGone = true; }
      };

      let used: ModelSpec | null = null;
      let fellBack = false;
      try {
        for await (const delta of streamAi({
          config,
          tier: choice.tier,
          messages,
          onModel: (spec, fb) => { used = spec; fellBack = fb; },
        })) {
          full += delta;
          send(delta);
        }
      } catch (e) {
        failed = e instanceof Error ? e.message : "AI request failed";
        console.error("[chat]", failed);
        // Shown to the user, but not saved: it isn't advice and shouldn't become part of the AI's history
        send(`${full ? "\n\n" : ""}⚠️ ${friendlyAiError(e)}`);
      }

      const answeredBy = used as ModelSpec | null;
      const latencyMs = Date.now() - startedAt;
      await logAiUsage({ client: supabase, userId: user.id, limited: choice.limited }, {
        task: "chat",
        requestedTier: choice.tier,
        run: answeredBy && full.trim() ? { used: answeredBy, fellBack, latencyMs } : undefined,
        error: failed ?? undefined,
        latencyMs,
      });

      if (full.trim()) {
        await supabase.from("ai_messages").insert({
          ...(parsed.data.assistantMessageId ? { id: parsed.data.assistantMessageId } : {}),
          conversation_id: convId,
          role: "assistant",
          content: full,
          metadata: {
            provider: answeredBy?.provider ?? config.provider,
            model: answeredBy?.modelId ?? config.modelId,
            model_version_id: answeredBy?.modelVersionId ?? config.modelVersionId,
            prompt_version_id: config.promptVersionId,
            tier: answeredBy?.tier ?? choice.tier,
            requested_tier: wanted.tier,
            route_reason: wanted.reason,
            ...(fellBack ? { fell_back: true } : {}),
            ...(choice.limited ? { limited: true } : {}),
            latency_ms: latencyMs,
            ...(failed ? { error: failed } : {}),
          } as Json,
        });
      }
      if (!clientGone) {
        try { controller.close(); } catch {}
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Conversation-Id": convId,
      "X-AI-Tier": choice.tier,
      ...(plan && plan.limits.ai_messages_per_day >= 0
        ? { "X-Plan-Messages-Left": String(Math.max(0, plan.limits.ai_messages_per_day - plan.usage.ai_messages_per_day - 1)) }
        : {}),
      ...(choice.limited ? { "X-AI-Limited": String(choice.limit) } : {}),
    },
  });
}
