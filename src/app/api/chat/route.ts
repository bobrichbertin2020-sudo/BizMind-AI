import { randomUUID } from "node:crypto";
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

/**
 * Greetings, thanks and short replies ("ok", "yes", "murakoze") don't need a search of the
 * research library, which costs about a second (an extra AI call). Real questions still get it.
 */
const SMALL_TALK = /^(hi|hello|hey|hallo|muraho|mwaramutse|mwiriwe|bite|amakuru|bonjour|bonsoir|salut|merci|thanks?|thank you|murakoze|ok(ay)?|yes|no|yego|oya|oui|non|sawa|good|great|nice|cool)\b[\s!.,?]*$/i;
function needsResearch(message: string): boolean {
  const m = message.trim();
  if (SMALL_TALK.test(m)) return false;
  return m.length >= 15 && m.split(/\s+/).length >= 3;
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  const { message, greeting } = parsed.data;
  let { conversationId } = parsed.data;
  let businessId = parsed.data.businessId ?? null;
  let ideaId = parsed.data.ideaId ?? null;

  // ---- step 1, all at once: profile, plan limit, AI settings, the conversation ----
  // (these don't depend on each other; one after another they cost a second or more)
  const [{ data: profile }, plan, config, existing] = await Promise.all([
    supabase.from("profiles").select("full_name, is_suspended, language").eq("id", user.id).single(),
    getPlanUsage(supabase),
    getAiConfig(supabase, "advisor_system"),
    conversationId
      ? supabase.from("ai_conversations").select("id, business_id, idea_id").eq("id", conversationId).maybeSingle()
      : null,
  ]);
  if (!profile || profile.is_suspended) return NextResponse.json({ error: "Account unavailable" }, { status: 403 });
  // ---- plan limit: AI messages per day (staff and unlimited plans pass) ----
  if (plan && atLimit(plan, "ai_messages_per_day")) {
    return NextResponse.json(
      { error: dailyMessageLimitText(plan), code: "plan_limit", limit: "ai_messages_per_day" },
      { status: 429 },
    );
  }

  // ---- conversation: create, or use the one loaded above (RLS ensures it's the user's own) ----
  const isNew = !conversationId;
  if (isNew) {
    const { data: conv, error } = await supabase.from("ai_conversations").insert({
      user_id: user.id,
      title: message.length > 60 ? `${message.slice(0, 57)}…` : message,
      business_id: businessId,
      idea_id: ideaId,
    }).select("id").single();
    if (error || !conv) return NextResponse.json({ error: error?.message ?? "Couldn't start chat" }, { status: 500 });
    conversationId = conv.id;
  } else {
    const conv = existing?.data;
    if (!conv) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    businessId = conv.business_id;
    ideaId = conv.idea_id;
  }

  const convId: string = conversationId!;

  // Big analysis → advanced slot, simple question → standard slot
  const wanted = classifyChatMessage(message, { deep: parsed.data.deep ?? false });
  const userMessageId = randomUUID();
  const now = Date.now();

  // ---- step 2, all at once: save the message, earlier messages, user context, advanced limit, research ----
  const [savedGreeting, savedMessage, history, context, choice, knowledge] = await Promise.all([
    isNew && greeting
      ? supabase.from("ai_messages").insert({
          // a moment earlier than the user's message, so the order stays right
          conversation_id: convId, role: "assistant", content: greeting, metadata: { kind: "greeting" },
          created_at: new Date(now - 1000).toISOString(),
        })
      : null,
    supabase.from("ai_messages").insert({
      id: userMessageId, conversation_id: convId, role: "user", content: message,
      created_at: new Date(now).toISOString(),
    }),
    // A new chat has no earlier messages beyond the greeting
    isNew
      ? Promise.resolve({ data: greeting ? [{ role: "assistant", content: greeting, id: "greeting" }] : [] })
      : supabase.from("ai_messages").select("id, role, content")
          .eq("conversation_id", convId).order("created_at", { ascending: false }).limit(HISTORY_LIMIT),
    buildUserContext(supabase, user.id, { businessId, ideaId }),
    tierForUser(supabase, user.id, config, wanted.tier),
    // Approved research passages relevant to this question (skipped for greetings and short replies)
    needsResearch(message) ? buildKnowledgeContext(supabase, config, message) : Promise.resolve(""),
  ]);
  if (savedMessage.error) return NextResponse.json({ error: savedMessage.error.message }, { status: 500 });
  if (savedGreeting?.error) console.error("[chat] greeting", savedGreeting.error.message);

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
    ...[...(history.data ?? [])]
      .filter((m) => m.id !== userMessageId)
      .slice(0, HISTORY_LIMIT - 1)
      .reverse()
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
    { role: "user", content: message },
  ];

  // ---- stream to the browser; always save the reply, even if the user leaves ----
  const encoder = new TextEncoder();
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
