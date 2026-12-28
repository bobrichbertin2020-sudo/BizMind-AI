import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

/**
 * Subscription plan limits. The limits themselves live in subscription_plans.limits
 * (edited in Admin → Billing). The database enforces them (migration 023):
 *   - businesses / business_ideas: insert triggers refuse anything over the limit
 *   - ai_messages_per_day: checked by /api/chat before it answers
 * -1 means unlimited; staff are always unlimited.
 */

type Client = SupabaseClient<Database>;

export const LIMIT_KEYS = ["ai_messages_per_day", "businesses", "business_ideas_per_month"] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

export type PlanUsage = {
  planSlug: string;
  planName: string;
  isStaff: boolean;
  limits: Record<LimitKey, number>;
  usage: Record<LimitKey, number>;
};

export const LIMIT_LABELS: Record<LimitKey, { label: string; period: string }> = {
  ai_messages_per_day: { label: "AI messages", period: "today" },
  businesses: { label: "Business profiles", period: "" },
  business_ideas_per_month: { label: "Saved ideas", period: "this month" },
};

/** Plan + usage for the signed-in user, or null when signed out / unavailable. */
export async function getPlanUsage(client: Client): Promise<PlanUsage | null> {
  const { data, error } = await client.rpc("my_plan_usage");
  if (error || !data || typeof data !== "object") {
    if (error) console.error("[plan usage]", error.message);
    return null;
  }
  const d = data as {
    plan_slug?: string; plan_name?: string; is_staff?: boolean;
    limits?: Record<string, number>; usage?: Record<string, number>;
  };
  const pick = (o: Record<string, number> | undefined, fallback: number) =>
    Object.fromEntries(LIMIT_KEYS.map((k) => [k, Number(o?.[k] ?? fallback)])) as Record<LimitKey, number>;
  return {
    planSlug: d.plan_slug ?? "free",
    planName: d.plan_name ?? "Free",
    isStaff: !!d.is_staff,
    limits: pick(d.limits, -1),
    usage: pick(d.usage, 0),
  };
}

export const isUnlimited = (limit: number) => limit < 0;

/** True when the user can't do one more of `key`. */
export function atLimit(p: PlanUsage, key: LimitKey): boolean {
  const limit = p.limits[key];
  return !isUnlimited(limit) && p.usage[key] >= limit;
}

export function dailyMessageLimitText(p: PlanUsage): string {
  const n = p.limits.ai_messages_per_day;
  return `You've used all ${n} AI message${n === 1 ? "" : "s"} included in your ${p.planName} plan today. ` +
    "They reset at midnight (Rwanda time), or upgrade your plan for more.";
}

/** The database refuses over-limit inserts with hint "plan_limit:<key>" and a readable message. */
export function isPlanLimitError(e: { hint?: string | null; message?: string } | null | undefined): boolean {
  return !!e?.hint?.startsWith("plan_limit:");
}
