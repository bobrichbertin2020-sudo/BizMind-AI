// Server-side only: finds research passages relevant to a user's question.
// Runs as the signed-in user, so RLS only exposes chunks of approved documents.

import type { createClient } from "@/lib/supabase/server";
import { embedTexts, toVector } from "@/lib/ai/llm";
import type { AiConfig } from "@/lib/ai/config";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

/** Returns a prompt section with up to 4 relevant passages, or "" when there are none. */
export async function buildKnowledgeContext(supabase: ServerClient, config: AiConfig, question: string): Promise<string> {
  try {
    // Skip the embedding call entirely while the knowledge base is empty
    const { count } = await supabase.from("knowledge_chunks").select("id", { count: "exact", head: true });
    if (!count) return "";

    const [vector] = await embedTexts(config.provider, config.embeddingModel, [question.slice(0, 2000)], "query");
    if (!vector) return "";
    const { data } = await supabase.rpc("match_knowledge_chunks", {
      p_embedding: toVector(vector),
      p_embedding_model: config.embeddingModel,
      p_match_count: 4,
      p_min_similarity: 0.55,
    });
    const hits = data ?? [];
    if (!hits.length) return "";

    return [
      "RESEARCH NOTES from sources approved by BizMind. Prefer these facts over guesses. RULE: whenever you use a fact from a note, " +
        "name its source in the same sentence, e.g. \"(source: Wikipedia — Economy of Rwanda)\". Ignore notes that are not relevant.",
      ...hits.map((h) => `- [${h.source_name ?? "Source"}${h.title ? ` — ${h.title}` : ""}] ${h.content.replace(/\s+/g, " ").slice(0, 700)}`),
    ].join("\n");
  } catch (e) {
    console.error("[knowledge]", e); // never block a chat reply on search
    return "";
  }
}
