import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

/**
 * Subscription plan limits. The limits themselves live in subscription_plans.limits
 * (edited in Admin → Billing). The database enforces them (migrations 023, 025):
 *   - businesses / business_ideas: insert triggers refuse anything over the limit
 *   - business_ideas_total is lifetime: a counter that deleting ideas never lowers
 *   - ai_messages_per_day: checked by /api/chat before it answers
 * -1 means unlimited; staff are always unlimited.
 */

type Client = SupabaseClient<Database>;

export const LIMIT_KEYS = ["ai_messages_per_day", "businesses", "business_ideas_total", "business_ideas_per_month"] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

export type PlanUsage = {
  planSlug: string;
  planName: string;
  isStaff: boolean;
  /** End of the paid period (null on Free) and whether it's in the 3-day grace period */
  expiresAt: string | null;
  inGrace: boolean;
  /** Whole days until expiresAt (negative in the grace period), worked out when loaded */
  daysLeft: number | null;
  limits: Record<LimitKey, number>;
  usage: Record<LimitKey, number>;
};

export const LIMIT_LABELS: Record<LimitKey, { label: string; period: string }> = {
  ai_messages_per_day: { label: "AI messages", period: "today" },
  businesses: { label: "Business profiles", period: "" },
  business_ideas_total: { label: "Business ideas", period: "in total" },
  business_ideas_per_month: { label: "Business ideas", period: "this month" },
};

/** Plan + usage for the signed-in user, or null when signed out / unavailable. */
export async function getPlanUsage(client: Client): Promise<PlanUsage | null> {
  const { data, error } = await client.rpc("my_plan_usage");
  if (error || !data || typeof data !== "object") {
    if (error) console.error("[plan usage]", error.message);
    return null;
  }
  const d = data as {
    plan_slug?: string; plan_name?: string; is_staff?: boolean; expires_at?: string | null; in_grace?: boolean;
    limits?: Record<string, number>; usage?: Record<string, number>;
  };
  const pick = (o: Record<string, number> | undefined, fallback: number) =>
    Object.fromEntries(LIMIT_KEYS.map((k) => [k, Number(o?.[k] ?? fallback)])) as Record<LimitKey, number>;
  return {
    planSlug: d.plan_slug ?? "free",
    planName: d.plan_name ?? "Free",
    isStaff: !!d.is_staff,
    expiresAt: d.expires_at ?? null,
    daysLeft: d.expires_at ? Math.ceil((new Date(d.expires_at).getTime() - Date.now()) / 86400_000) : null,
    inGrace: !!d.in_grace,
    limits: pick(d.limits, -1),
    usage: pick(d.usage, 0),
  };
}

export const isUnlimited = (limit: number) => limit < 0;

/**
 * Rows to show in usage meters. Ideas can be limited for life (Free) and/or per month;
 * show whichever applies, or the lifetime total as "unlimited" when neither does.
 */
export function visibleLimitKeys(p: PlanUsage): LimitKey[] {
  const ideaKeys = (["business_ideas_total", "business_ideas_per_month"] as const).filter((k) => !isUnlimited(p.limits[k]));
  return ["ai_messages_per_day", "businesses", ...(ideaKeys.length ? ideaKeys : (["business_ideas_total"] as const))];
}

/** True when the user can't do one more of `key`. */
export function atLimit(p: PlanUsage, key: LimitKey): boolean {
  const limit = p.limits[key];
  return !isUnlimited(limit) && p.usage[key] >= limit;
}

/** Why the user can't save another business idea, or null if they can. */
export function ideaLimitText(p: PlanUsage): string | null {
  if (atLimit(p, "business_ideas_total")) {
    const n = p.limits.business_ideas_total;
    return `Your ${p.planName} plan includes ${n} business idea${n === 1 ? "" : "s"} in total, and you've used ${n === 1 ? "it" : "them all"}. ` +
      "Upgrade to a paid plan for unlimited ideas.";
  }
  if (atLimit(p, "business_ideas_per_month")) {
    const n = p.limits.business_ideas_per_month;
    return `Your ${p.planName} plan allows ${n} saved business idea${n === 1 ? "" : "s"} a month, and you've used ${n === 1 ? "it" : "them all"}. ` +
      "Upgrade your plan to save more.";
  }
  return null;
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
