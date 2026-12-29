import type { createClient } from "@/lib/supabase/server";
import { normalizeProvider, type AiProvider } from "@/lib/ai/llm";
import type { ServiceClient } from "@/lib/supabase/service";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export type AiTier = "standard" | "advanced";

/** One AI slot's active model: what to call and how. */
export interface ModelSpec {
  tier: AiTier;
  provider: AiProvider;
  modelId: string;
  modelVersionId: string | null;
  temperature: number | undefined;
  maxTokens: number | undefined;
  reasoningEffort: string | undefined;
}

export interface AiConfig {
  /** Everyday tasks (Gemini). The top-level provider/model fields below mirror this slot. */
  standard: ModelSpec;
  /** Big business analysis (OpenAI). Null when no advanced version is active. */
  advanced: ModelSpec | null;
  /** Which provider serves the active model version (its API key comes from env). */
  provider: AiProvider;
  modelId: string;
  /** Embedding model for knowledge search (vectors are only compared within one model). */
  embeddingModel: string;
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

type ModelRow = {
  id: string;
  model_id: string;
  provider?: string;
  embedding_model?: string;
  configuration: {
    temperature?: number; max_tokens?: number; transcription_model?: string; reasoning_effort?: string;
  } | null;
} | null;

type RpcResult = { model: ModelRow; advanced?: ModelRow; prompt: { id: string; content: string } | null } | null;

function toModelSpec(model: NonNullable<ModelRow>, tier: AiTier): ModelSpec {
  const conf = model.configuration ?? {};
  return {
    tier,
    provider: normalizeProvider(model.provider),
    modelId: model.model_id,
    modelVersionId: model.id,
    temperature: typeof conf.temperature === "number" ? conf.temperature : undefined,
    maxTokens: typeof conf.max_tokens === "number" ? Math.min(conf.max_tokens, 8192) : 1500,
    reasoningEffort: typeof conf.reasoning_effort === "string" ? conf.reasoning_effort : undefined,
  };
}

function toAiConfig(model: ModelRow, prompt: { id: string; content: string } | null, advanced: ModelRow = null): AiConfig {
  const conf = model?.configuration ?? {};
  // No active version: fall back to env (AI_PROVIDER, then that provider's default model)
  const provider = normalizeProvider(model ? model.provider : process.env.AI_PROVIDER);
  const isGemini = provider === "gemini";
  const modelId =
    model?.model_id ||
    (isGemini ? process.env.GEMINI_MODEL || "gemini-3.5-flash-lite" : process.env.OPENAI_MODEL || "gpt-4o-mini");
  const defaultEmbedding = isGemini ? "gemini-embedding-001" : process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small";

  const temperature = typeof conf.temperature === "number" ? conf.temperature : undefined;
  const maxTokens = typeof conf.max_tokens === "number" ? Math.min(conf.max_tokens, 4096) : 1500;
  const reasoningEffort = typeof conf.reasoning_effort === "string" ? conf.reasoning_effort : undefined;

  return {
    standard: { tier: "standard", provider, modelId, modelVersionId: model?.id ?? null, temperature, maxTokens, reasoningEffort },
    advanced: advanced ? toModelSpec(advanced, "advanced") : null,
    provider,
    modelId,
    embeddingModel: model?.embedding_model || defaultEmbedding,
    transcriptionModel:
      (typeof conf.transcription_model === "string" && conf.transcription_model) ||
      (isGemini ? modelId : process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-transcribe"),
    modelVersionId: model?.id ?? null,
    temperature,
    maxTokens,
    reasoningEffort,
    promptVersionId: prompt?.id ?? null,
    promptContent: prompt?.content ?? null,
  };
}

/**
 * Active model + prompt come from versioned records managed in Admin → AI.
 * Falls back to env (AI_PROVIDER / OPENAI_MODEL / GEMINI_MODEL) only if no model version is active.
 */
export async function getAiConfig(supabase: ServerClient, promptType: string): Promise<AiConfig> {
  const { data } = await supabase.rpc("get_active_ai_config", { p_prompt_type: promptType });
  const cfg = (data ?? null) as RpcResult;
  return toAiConfig(cfg?.model ?? null, cfg?.prompt ?? null, cfg?.advanced ?? null);
}

/** Same as getAiConfig, for background jobs that run with the service role (no signed-in user). */
export async function getAiConfigAsService(service: ServiceClient, promptType: string): Promise<AiConfig> {
  const activeModel = (tier: AiTier) =>
    service.from("ai_model_versions").select("id, model_id, provider, embedding_model, configuration")
      .eq("is_active", true).eq("tier", tier)
      .order("activated_at", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
  const [{ data: model }, { data: advanced }, { data: prompt }] = await Promise.all([
    activeModel("standard"),
    activeModel("advanced"),
    service.from("ai_prompt_versions").select("id, content")
      .eq("is_active", true).eq("prompt_type", promptType)
      .order("activated_at", { ascending: false, nullsFirst: false }).limit(1).maybeSingle(),
  ]);
  return toAiConfig(
    (model ?? null) as ModelRow,
    (prompt ?? null) as { id: string; content: string } | null,
    (advanced ?? null) as ModelRow,
  );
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

export const FALLBACK_TRANSLATOR_PROMPT = `Translate the text the user sends into {{target_language}}.
Keep the meaning, every number, amount, name and the Markdown formatting exactly as they are; do not add or remove anything.
Keep RWF, MTN MoMo, Airtel Money, RDB and RRA unchanged. Write natural, correct language as people in Rwanda use it.
Return only the translation.`;
