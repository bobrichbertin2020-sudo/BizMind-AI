import type { createClient } from "@/lib/supabase/server";
import { normalizeProvider, type AiProvider } from "@/lib/ai/llm";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export interface AiConfig {
  /** Which provider serves the active model version (its API key comes from env). */
  provider: AiProvider;
  modelId: string;
  /** Speech-to-text model; set "transcription_model" in a model version's configuration to change it. */
  transcriptionModel: string;
  modelVersionId: string | null;
  temperature: number | undefined;
  maxTokens: number | undefined;
  /** Optional thinking budget for reasoning models ("none" | "low" | ...). */
  reasoningEffort: string | undefined;
  promptVersionId: string | null;
  promptContent: string | null;
}

type RpcResult = {
  model: {
    id: string;
    model_id: string;
    provider?: string;
    configuration: {
      temperature?: number; max_tokens?: number; transcription_model?: string; reasoning_effort?: string;
    } | null;
  } | null;
  prompt: { id: string; content: string } | null;
} | null;

/**
 * Active model + prompt come from versioned records managed in Admin → AI.
 * Falls back to env (AI_PROVIDER / OPENAI_MODEL / GEMINI_MODEL) only if no model version is active.
 */
export async function getAiConfig(supabase: ServerClient, promptType: string): Promise<AiConfig> {
  const { data } = await supabase.rpc("get_active_ai_config", { p_prompt_type: promptType });
  const cfg = (data ?? null) as RpcResult;
  const conf = cfg?.model?.configuration ?? {};
  // No active version: fall back to env (AI_PROVIDER, then that provider's default model)
  const provider = normalizeProvider(cfg?.model ? cfg.model.provider : process.env.AI_PROVIDER);
  const isGemini = provider === "gemini";
  const modelId =
    cfg?.model?.model_id ||
    (isGemini ? process.env.GEMINI_MODEL || "gemini-3.5-flash-lite" : process.env.OPENAI_MODEL || "gpt-4o-mini");

  return {
    provider,
    modelId,
    transcriptionModel:
      (typeof conf.transcription_model === "string" && conf.transcription_model) ||
      (isGemini ? modelId : process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-transcribe"),
    modelVersionId: cfg?.model?.id ?? null,
    temperature: typeof conf.temperature === "number" ? conf.temperature : undefined,
    maxTokens: typeof conf.max_tokens === "number" ? Math.min(conf.max_tokens, 4096) : 1500,
    reasoningEffort: typeof conf.reasoning_effort === "string" ? conf.reasoning_effort : undefined,
    promptVersionId: cfg?.prompt?.id ?? null,
    promptContent: cfg?.prompt?.content ?? null,
  };
}

export function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => vars[key] ?? "");
}

/** Used only when migration 011 (which seeds the v1 prompt) hasn't been run yet. */
export const FALLBACK_ADVISOR_PROMPT = `You are BizMind, a warm, practical business advisor for entrepreneurs in Rwanda.
You are talking to {{user_name}}. Reply in the user's language, use RWF for money, ask at most two questions at a time,
suggest 2–3 concrete business ideas with startup cost, monthly revenue range, risks and first steps, and tell the user
they can press "Save idea" at the top of the chat when an idea is clear.

{{context}}`;

export const FALLBACK_VOICE_CLEANUP_PROMPT = `Clean up this speech-to-text transcript into the clear message the user meant to type.
Keep the same language (do not translate), fix recognition errors, add punctuation, remove filler words and repetitions,
and do not add any new information. Return only the cleaned text.`;

export const FALLBACK_EXTRACTOR_PROMPT = `Extract the business idea the user is most interested in from this conversation.
Return JSON with keys: title, summary, industry_name, location, startup_cost_rwf, monthly_revenue_rwf,
target_customers, revenue_model, next_steps (array), risks (array). Use null when unknown.`;
