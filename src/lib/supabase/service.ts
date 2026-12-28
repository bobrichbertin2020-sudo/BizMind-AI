// Server-side only: Supabase client with the service role key, for background
// jobs (weekly AI review, research worker) that run without a signed-in user.
// It bypasses RLS, so only use it in code that does its own checks.
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export type ServiceClient = ReturnType<typeof createSupabaseClient<Database>>;

export function createServiceClient(): ServiceClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase service role is not configured");
  return createSupabaseClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
