// Server-side only. Talks to the AI provider chosen by the active model version
// (Admin → AI). API keys come only from environment variables, one per provider:
//   openai → OPENAI_API_KEY      gemini → GEMINI_API_KEY
// Keys are never stored in the database or sent to the browser, so switching
// provider/model never replaces or exposes a key.
//
// Gemini is reached through its OpenAI-compatible endpoint for chat, so both
// providers share one request/stream format. Speech-to-text differs and is
// handled per provider in transcribeAudio().

export type AiProvider = "openai" | "gemini";
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

interface CallOptions {
  provider?: AiProvider;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  /** Thinking budget for reasoning models: "none" | "minimal" | "low" | "medium" | "high". */
  reasoningEffort?: string;
  json?: boolean;
  signal?: AbortSignal;
}

const PROVIDERS: Record<AiProvider, { name: string; chatUrl: string; keyEnv: string }> = {
  openai: {
    name: "OpenAI",
    chatUrl: "https://api.openai.com/v1/chat/completions",
    keyEnv: "OPENAI_API_KEY",
  },
  gemini: {
    name: "Gemini",
    chatUrl: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    keyEnv: "GEMINI_API_KEY",
  },
};

const GEMINI_NATIVE = "https://generativelanguage.googleapis.com/v1beta/models";

export function normalizeProvider(p: unknown): AiProvider {
  return p === "gemini" ? "gemini" : "openai";
}

function apiKey(provider: AiProvider): string {
  const env = PROVIDERS[provider].keyEnv;
  const key = process.env[env];
  if (!key) {
    const err = new Error(`${env} is not configured on the server`) as AiError;
    err.code = "missing_api_key";
    throw err;
  }
  return key;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Temporary overload ("high demand", rate limit) — worth retrying; out of credits is not. */
function isTransient(status: number, body: string) {
  if (status === 503 || status === 500 || status === 502 || status === 504) return true;
  return status === 429 && !/insufficient_quota|credit|billing/i.test(body);
}

async function post(opts: CallOptions, stream: boolean, retries = 2, attempt = 0): Promise<Response> {
  const provider = opts.provider ?? "openai";
  const body: Record<string, unknown> = { model: opts.model, messages: opts.messages, stream };
  if (opts.temperature !== undefined) body.temperature = opts.temperature;
  if (opts.maxTokens) {
    // Gemini's compatibility layer uses the classic field name
    body[provider === "gemini" ? "max_tokens" : "max_completion_tokens"] = opts.maxTokens;
  }
  if (opts.reasoningEffort) body.reasoning_effort = opts.reasoningEffort;
  if (opts.json) body.response_format = { type: "json_object" };

  const res = await fetch(PROVIDERS[provider].chatUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey(provider)}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!res.ok) {
    const text = await res.text();
    // Some models reject optional parameters — retry once without the one they name.
    if (res.status === 400 && retries > 0) {
      if (opts.temperature !== undefined && /temperature/i.test(text)) {
        return post({ ...opts, temperature: undefined }, stream, retries - 1, attempt);
      }
      if (opts.reasoningEffort && /reasoning|thinking/i.test(text)) {
        return post({ ...opts, reasoningEffort: undefined }, stream, retries - 1, attempt);
      }
    }
    // Retry temporary overloads with a growing wait (≈2s, 6s), unless the caller cancelled
    if (isTransient(res.status, text) && attempt < 2 && !opts.signal?.aborted) {
      await sleep(2000 * (attempt * 2 + 1));
      return post(opts, stream, retries, attempt + 1);
    }
    // Still overloaded: try the backup model once (Gemini only; set GEMINI_FALLBACK_MODEL to change it)
    const fallback = provider === "gemini" ? process.env.GEMINI_FALLBACK_MODEL || "gemini-3.1-flash-lite" : null;
    if (isTransient(res.status, text) && fallback && fallback !== opts.model && !opts.signal?.aborted) {
      console.warn(`[ai] ${opts.model} overloaded (${res.status}); using backup model ${fallback}`);
      return post({ ...opts, model: fallback }, stream, retries, 2);
    }
    throw aiError(res.status, text, `${PROVIDERS[provider].name} error`);
  }
  return res;
}

export type AiError = Error & { status?: number; code?: string };

function aiError(status: number, body: string, prefix: string): AiError {
  let message = body;
  let code: string | undefined;
  try {
    let parsed = JSON.parse(body) as unknown;
    if (Array.isArray(parsed)) parsed = parsed[0]; // Gemini sometimes wraps errors in an array
    const e = (parsed as { error?: { message?: string; code?: string | number; type?: string; status?: string } }).error;
    message = e?.message ?? body;
    code = (typeof e?.code === "string" ? e.code : undefined) ?? e?.status ?? e?.type;
  } catch {}
  const err = new Error(`${prefix} ${status}: ${message}`) as AiError;
  err.status = status;
  err.code = code;
  return err;
}

/** A message that's safe and useful to show an end user for an AI failure. */
export function friendlyAiError(e: unknown): string {
  const err = e as AiError;
  if (err?.code === "missing_api_key" || err?.status === 401 || err?.status === 403 || /API key not valid/i.test(err?.message ?? "")) {
    return "BizMind's AI service isn't set up correctly. Please tell the administrator.";
  }
  if (err?.code === "insufficient_quota" || err?.code === "credit_balance_exhausted") {
    return "BizMind's AI service is temporarily unavailable. Please try again later.";
  }
  if (err?.status === 429 || err?.code === "RESOURCE_EXHAUSTED") {
    return "BizMind is very busy right now. Please wait a moment and try again.";
  }
  if (err?.status === 503 || err?.code === "UNAVAILABLE") {
    return "The AI service is overloaded right now. Please try again in a moment.";
  }
  return "Sorry, something went wrong with the AI. Please try again in a moment.";
}

/** Streams the assistant reply as text deltas. */
export async function* streamChat(opts: CallOptions): AsyncGenerator<string> {
  const res = await post(opts, true);
  if (!res.body) throw new Error("AI provider returned an empty stream");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newline: number;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        const json = JSON.parse(data) as { choices?: { delta?: { content?: string } }[] };
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch {
        // ignore keep-alive / partial lines
      }
    }
  }
}

/** One-shot plain-text completion. */
export async function completeText(opts: Omit<CallOptions, "json">): Promise<string> {
  const res = await post(opts, false);
  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return (json.choices?.[0]?.message?.content ?? "").trim();
}

/** One-shot completion that must return a JSON object. */
export async function completeJson<T>(opts: Omit<CallOptions, "json">): Promise<T> {
  const res = await post({ ...opts, json: true }, false);
  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  let content = (json.choices?.[0]?.message?.content ?? "{}").trim();
  // Tolerate ```json fences some models add even in JSON mode
  content = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(content) as T;
}

/**
 * Speech-to-text. Language is auto-detected (works for English, Kinyarwanda, French).
 * `prompt` biases recognition toward expected words (place names, currency…).
 */
export async function transcribeAudio(
  file: Blob,
  filename: string,
  model: string,
  prompt?: string,
  provider: AiProvider = "openai",
): Promise<string> {
  if (provider === "gemini") return transcribeWithGemini(file, model, prompt);

  const form = new FormData();
  form.append("file", file, filename);
  form.append("model", model);
  form.append("response_format", "json");
  if (prompt) form.append("prompt", prompt);

  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey("openai")}` },
    body: form,
  });
  if (!res.ok) throw aiError(res.status, await res.text(), "OpenAI transcription error");
  const json = (await res.json()) as { text?: string };
  return (json.text ?? "").trim();
}

/** Gemini has no transcription endpoint: send the audio inline and ask for a verbatim transcript. */
async function transcribeWithGemini(file: Blob, model: string, prompt?: string): Promise<string> {
  const mimeType = (file.type || "audio/webm").split(";")[0];
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  const instruction =
    "Transcribe this audio recording word for word, in the language it is spoken (English, Kinyarwanda or French). " +
    "Do not translate, summarise or answer it. Return only the transcript text. If there is no speech, return nothing." +
    (prompt ? `\nContext and vocabulary that may appear: ${prompt}` : "");

  const res = await fetch(`${GEMINI_NATIVE}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": apiKey("gemini"), "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: instruction }, { inline_data: { mime_type: mimeType, data } }] }],
      generationConfig: { temperature: 0 },
    }),
  });
  if (!res.ok) throw aiError(res.status, await res.text(), "Gemini transcription error");
  const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
}

// ------------------------------------------------------------------
// Embeddings (knowledge base). Always 1536 numbers, to match knowledge_chunks.
// ------------------------------------------------------------------
export const EMBEDDING_DIMENSIONS = 1536;

/**
 * Turns texts into vectors for similarity search. `purpose` lets Gemini optimise
 * for stored documents vs. search queries. Batches are capped at 100 texts.
 */
export async function embedTexts(
  provider: AiProvider,
  model: string,
  texts: string[],
  purpose: "document" | "query" = "document",
): Promise<number[][]> {
  if (!texts.length) return [];
  if (texts.length > 100) throw new Error("Embed at most 100 texts at a time");
  const clean = texts.map((t) => t.slice(0, 8000));

  if (provider === "gemini") {
    const res = await fetch(`${GEMINI_NATIVE}/${encodeURIComponent(model)}:batchEmbedContents`, {
      method: "POST",
      headers: { "x-goog-api-key": apiKey("gemini"), "Content-Type": "application/json" },
      body: JSON.stringify({
        requests: clean.map((text) => ({
          model: `models/${model}`,
          content: { parts: [{ text }] },
          outputDimensionality: EMBEDDING_DIMENSIONS,
          taskType: purpose === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
        })),
      }),
    });
    if (!res.ok) throw aiError(res.status, await res.text(), "Gemini embedding error");
    const json = (await res.json()) as { embeddings?: { values: number[] }[] };
    return (json.embeddings ?? []).map((e) => e.values);
  }

  const res = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey("openai")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, input: clean, dimensions: EMBEDDING_DIMENSIONS }),
  });
  if (!res.ok) throw aiError(res.status, await res.text(), "OpenAI embedding error");
  const json = (await res.json()) as { data?: { embedding: number[]; index: number }[] };
  return (json.data ?? []).sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

/** pgvector text format: "[0.1,0.2,...]" */
export const toVector = (v: number[]) => `[${v.join(",")}]`;
