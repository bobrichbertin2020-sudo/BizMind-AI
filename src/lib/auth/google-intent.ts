import type { User } from "@supabase/supabase-js";

/**
 * One email = one account. Supabase creates an account the first time it sees a Google email,
 * whichever page the button was on, so after Google sends the user back we check what they meant:
 *   - "login"  (Sign in page): only existing accounts may sign in; an account created by this
 *              very click is removed again.
 *   - "signup" (Get started free): an email that already has an account is not signed in; the
 *              user is told to log in instead.
 */
export type GoogleIntent = "signup" | "login";
export type GoogleOutcome = "continue" | "remove_new_account" | "account_exists";

/** Created by this sign-in: made in the last 2 minutes and signed in at the moment it was created. */
export function isBrandNewAccount(user: Pick<User, "created_at" | "last_sign_in_at">, now = Date.now()): boolean {
  const created = Date.parse(user.created_at);
  const lastSignIn = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : created;
  if (!Number.isFinite(created)) return false;
  return now - created < 2 * 60_000 && Math.abs(lastSignIn - created) < 15_000;
}

/** Only Google can sign in to it (so removing it can't take away a password the person set). */
export function isGoogleOnly(user: Pick<User, "identities">): boolean {
  const ids = user.identities ?? [];
  return ids.length > 0 && ids.every((i) => i.provider === "google");
}

export function decideGoogleOutcome(
  intent: GoogleIntent | null,
  user: Pick<User, "created_at" | "last_sign_in_at" | "identities">,
  now = Date.now(),
): GoogleOutcome {
  if (!intent) return "continue"; // e.g. connecting Google in Settings
  const brandNew = isBrandNewAccount(user, now);
  if (intent === "login") return brandNew && isGoogleOnly(user) ? "remove_new_account" : "continue";
  return brandNew ? "continue" : "account_exists";
}
