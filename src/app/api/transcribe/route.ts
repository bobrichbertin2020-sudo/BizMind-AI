import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { completeText, friendlyAiError, transcribeAudio } from "@/lib/ai/llm";
import { FALLBACK_VOICE_CLEANUP_PROMPT, getAiConfig } from "@/lib/ai/config";
import { runAi } from "@/lib/ai/router";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES = 15 * 1024 * 1024; // ~10+ minutes of compressed speech; recorder stops at 2 min
const EXT: Record<string, string> = {
  "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "mp4", "audio/mpeg": "mp3",
  "audio/wav": "wav", "audio/x-m4a": "m4a", "audio/m4a": "m4a",
};

// Biases recognition toward words BizMind users often say
const VOCAB_HINT =
  "Business conversation in Rwanda. Words: Kigali, Musanze, Huye, Rubavu, Nyabugogo, Kimironko, RWF, Rwandan francs, " +
  "MoMo, MTN, Airtel Money, RDB, RRA, VAT, SACCO, BDF, boutique, salon, agriculture, ibirayi, inyanya, amafaranga.";

/**
 * Voice message → clean text. The audio is sent to the active AI provider for transcription and is not stored.
 * Returns both the raw transcript and the cleaned version so the user can compare.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });

  const { data: profile } = await supabase.from("profiles").select("is_suspended").eq("id", user.id).single();
  if (!profile || profile.is_suspended) return NextResponse.json({ error: "Account unavailable" }, { status: 403 });

  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof Blob)) return NextResponse.json({ error: "No recording received" }, { status: 400 });
  if (audio.size < 1000) return NextResponse.json({ error: "The recording is too short. Hold on a little longer." }, { status: 400 });
  if (audio.size > MAX_BYTES) return NextResponse.json({ error: "The recording is too long. Please keep it under 2 minutes." }, { status: 413 });

  const baseType = (audio.type || "audio/webm").split(";")[0];
  if (!baseType.startsWith("audio/")) return NextResponse.json({ error: "Unsupported audio format" }, { status: 415 });
  const filename = `voice.${EXT[baseType] ?? "webm"}`;

  const [modelCfg, cleanupCfg] = await Promise.all([
    getAiConfig(supabase, "advisor_system"),
    getAiConfig(supabase, "voice_cleanup"),
  ]);

  // 1) Speech → raw text (on OpenAI, fall back to whisper-1 if the configured model is unavailable)
  const provider = modelCfg.provider;
  let raw: string;
  try {
    raw = await transcribeAudio(audio, filename, modelCfg.transcriptionModel, VOCAB_HINT, provider);
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (provider === "openai" && modelCfg.transcriptionModel !== "whisper-1" && (status === 400 || status === 404)) {
      try {
        raw = await transcribeAudio(audio, filename, "whisper-1", VOCAB_HINT, provider);
      } catch (e2) {
        console.error("[transcribe]", e2);
        return NextResponse.json({ error: friendlyAiError(e2) }, { status: 502 });
      }
    } else {
      console.error("[transcribe]", e);
      return NextResponse.json({ error: friendlyAiError(e) }, { status: 502 });
    }
  }

  if (!raw) return NextResponse.json({ error: "I couldn't hear anything. Check your microphone and try again." }, { status: 422 });

  // 2) Raw text → clean, readable message in the same language
  let text = raw;
  try {
    const { result: cleaned } = await runAi({
      config: cleanupCfg,
      tier: "standard",
      task: "voice_cleanup",
      call: (spec) => completeText({
        provider: spec.provider,
        model: spec.modelId,
        reasoningEffort: spec.reasoningEffort,
        messages: [
          { role: "system", content: cleanupCfg.promptContent ?? FALLBACK_VOICE_CLEANUP_PROMPT },
          { role: "user", content: raw },
        ],
        temperature: 0.2,
        maxTokens: 1200,
      }),
    });
    if (cleaned) text = cleaned.replace(/^["“]|["”]$/g, "").trim();
  } catch (e) {
    console.error("[transcribe:cleanup]", e); // raw transcript is still useful
  }

  return NextResponse.json({ raw, text, promptVersionId: cleanupCfg.promptVersionId });
}
