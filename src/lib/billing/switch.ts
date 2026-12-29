import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

/**
 * Payments on/off (Admin → Billing, migration 029). Off = "free mode": BizMind is free for
 * everyone, the database lifts every plan limit, and nothing about plans or payments is shown
 * to users. All payment code stays in place; turning the switch on brings it all back.
 * When unsure (e.g. the database can't be reached), treat payments as off.
 */
export async function isBillingEnabled(client: SupabaseClient<Database>): Promise<boolean> {
  const { data, error } = await client.rpc("billing_enabled");
  if (error) {
    console.error("[billing switch]", error.message);
    return false;
  }
  return data === true;
}
