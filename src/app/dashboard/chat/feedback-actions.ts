"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export type FeedbackResult = { ok: true } | { ok: false; error: string };

const schema = z.object({
  messageId: z.string().uuid(),
  rating: z.union([z.literal(1), z.literal(5), z.null()]),
  comment: z.string().trim().max(1000).nullish(),
});

/**
 * 👍 (5) / 👎 (1) on one AI answer. Rating again changes it; null removes it.
 * The database checks the answer is in the user's own chat and records which
 * model + prompt version produced it (used by the weekly AI review).
 */
export async function rateAnswer(input: z.input<typeof schema>): Promise<FeedbackResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid feedback" };
  const { messageId, rating, comment } = parsed.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again" };

  const { data: existing } = await supabase.from("ai_feedback").select("id")
    .eq("user_id", user.id).eq("message_id", messageId).maybeSingle();

  if (rating === null) {
    if (existing) await supabase.from("ai_feedback").delete().eq("id", existing.id);
    return { ok: true };
  }

  const { error } = existing
    ? await supabase.from("ai_feedback").update({ rating, comment: comment ?? null }).eq("id", existing.id)
    : await supabase.from("ai_feedback").insert({
        user_id: user.id, message_id: messageId, rating, comment: comment ?? null, feedback_type: "thumbs",
      });
  if (error) return { ok: false, error: "Couldn't save your feedback" };
  return { ok: true };
}
