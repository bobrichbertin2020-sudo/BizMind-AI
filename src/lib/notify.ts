import { createServiceClient } from "@/lib/supabase/service";
import type { Json } from "@/types/database";

/**
 * Server-only: create one notification (migration 032's notify()).
 * Respects the user's notification settings and the dedupe key. Never throws:
 * a notification must never break the action that caused it.
 */
export async function notifyUser(input: {
  userId: string;
  type: string;
  data?: Record<string, unknown>;
  link?: string | null;
  dedupeKey?: string | null;
}): Promise<void> {
  try {
    const { error } = await createServiceClient().rpc("notify", {
      p_user: input.userId,
      p_type: input.type,
      p_data: (input.data ?? {}) as Json,
      p_link: input.link ?? null,
      p_dedupe: input.dedupeKey ?? null,
    });
    if (error) console.error("[notify]", input.type, error.message);
  } catch (e) {
    console.error("[notify]", input.type, (e as Error).message);
  }
}
