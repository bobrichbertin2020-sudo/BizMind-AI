import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { completeJson, friendlyAiError } from "@/lib/ai/llm";
import { FALLBACK_EXTRACTOR_PROMPT, getAiConfig } from "@/lib/ai/config";
import { runAi } from "@/lib/ai/router";
import { getPlanUsage, ideaLimitText } from "@/lib/billing/limits";

export const runtime = "nodejs";
export const maxDuration = 60;

export interface IdeaDraft {
  title: string;
  summary: string | null;
  industry_name: string | null;
  location: string | null;
  startup_cost_rwf: number | null;
  monthly_revenue_rwf: number | null;
  target_customers: string | null;
  revenue_model: string | null;
  next_steps: string[];
  risks: string[];
}

const num = z.preprocess(
  (v) => (typeof v === "string" ? Number(v.replace(/[^\d.]/g, "")) || null : v),
  z.number().nonnegative().nullable().catch(null)
);
const text = z.string().nullable().catch(null);
const list = z.array(z.string()).catch([]);

const draftSchema = z.object({
  title: z.string().catch("My business idea"),
  summary: text,
  industry_name: text,
  location: text,
  startup_cost_rwf: num,
  monthly_revenue_rwf: num,
  target_customers: text,
  revenue_model: text,
  next_steps: list,
  risks: list,
});

/** Reads a chat and drafts a structured idea the user can review before saving. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });

  // No ideas left on the plan: don't spend an AI call drafting one that can't be saved
  const plan = await getPlanUsage(supabase);
  const blocked = plan ? ideaLimitText(plan) : null;
  if (blocked) return NextResponse.json({ error: blocked, code: "plan_limit" }, { status: 403 });

  const body = z.object({ conversationId: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const { data: messages } = await supabase.from("ai_messages").select("role, content")
    .eq("conversation_id", body.data.conversationId).order("created_at").limit(60);
  if (!messages?.length) return NextResponse.json({ error: "This chat has no messages yet" }, { status: 404 });

  const config = await getAiConfig(supabase, "idea_extractor");
  const transcript = messages
    .filter((m) => m.role !== "system")
    .map((m) => `${m.role === "user" ? "USER" : "ADVISOR"}: ${m.content}`)
    .join("\n\n")
    .slice(-24000);

  try {
    const { result: raw } = await runAi({
      config,
      tier: "standard",
      task: "idea_extract",
      usage: { client: supabase, userId: user.id },
      call: (spec) => completeJson<unknown>({
        provider: spec.provider,
        model: spec.modelId,
        reasoningEffort: spec.reasoningEffort,
        messages: [
          { role: "system", content: config.promptContent ?? FALLBACK_EXTRACTOR_PROMPT },
          { role: "user", content: transcript },
        ],
        temperature: 0.2,
        maxTokens: 1200,
      }),
    });
    const draft: IdeaDraft = draftSchema.parse(raw ?? {});
    return NextResponse.json({ draft });
  } catch (e) {
    console.error("[ideas/extract]", e);
    return NextResponse.json({ error: friendlyAiError(e) }, { status: 502 });
  }
}
