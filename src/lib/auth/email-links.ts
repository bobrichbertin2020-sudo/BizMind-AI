/**
 * Shared helpers for Supabase auth emails (confirm sign-up, reset password, change email).
 *
 * Every email link comes back through /auth/callback (or /auth/confirm), which signs the user in
 * on the server and then sends them on to `next`. Supabase reports problems with a link
 * (expired, already used…) after a "#" in the address, which only the browser can read:
 * readAuthHashError() picks those up on the page the user lands on.
 */

/** Where an email link should return to. `next` must be a same-site path. */
export function authCallbackUrl(next: string): string {
  return `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext(next))}`;
}

/** Only same-site paths ("/x"), never "//evil.com" or "https://…". */
export function safeNext(next: string | null | undefined, fallback = "/dashboard/chat"): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;
}

type AuthErrorLike = { message?: string; code?: string; status?: number } | null | undefined;

/** Turns a Supabase auth error into a message a normal user understands. */
export function friendlyAuthError(error: AuthErrorLike): string {
  const msg = (error?.message ?? "").toLowerCase();
  const code = error?.code ?? "";

  if (code === "over_email_send_rate_limit" || msg.includes("email rate limit")) {
    return "Too many emails were sent in a short time. Please wait a few minutes and try again.";
  }
  const wait = msg.match(/after (\d+) seconds?/);
  if (code === "over_request_rate_limit" || wait) {
    return wait
      ? `For your security, please wait ${wait[1]} seconds before asking for another email.`
      : "Too many attempts. Please wait a minute and try again.";
  }
  // The database refuses a second account for the same email (incl. Gmail dot/plus variants)
  if (msg.includes("database error saving new user") || msg.includes("already has an account")) {
    return "An account with this email already exists. Log in, or reset your password if you forgot it.";
  }
  if (msg.includes("error sending") || code === "unexpected_failure") {
    return "We couldn't send the email right now. Please try again in a few minutes.";
  }
  if (code === "email_not_confirmed" || msg.includes("email not confirmed")) {
    return "Please confirm your email address first. Check your inbox (and spam folder).";
  }
  if (code === "invalid_credentials" || msg.includes("invalid login credentials")) {
    return "Incorrect email or password.";
  }
  if (code === "user_already_exists" || msg.includes("already registered")) {
    return "An account with this email already exists. Sign in, or reset your password.";
  }
  if (code === "weak_password" || msg.includes("password should")) {
    return "That password is too weak. Use at least 8 characters with a capital letter and a number.";
  }
  if (code === "same_password" || msg.includes("different from the old")) {
    return "Your new password must be different from your old one.";
  }
  if (code === "signup_disabled" || msg.includes("signups not allowed")) {
    return "New sign-ups are closed right now. Please try again later.";
  }
  if (code === "email_address_invalid" || msg.includes("invalid format") || msg.includes("is invalid")) {
    return "That email address doesn't look right. Please check it.";
  }
  if (msg.includes("session") && msg.includes("missing")) {
    return "This reset link has expired. Please request a new one.";
  }
  if (code === "otp_expired" || /token has expired|token is invalid|invalid otp/.test(msg)) {
    return "That code is wrong or has expired. Check it, or ask for a new email.";
  }
  if (code === "provider_disabled" || msg.includes("unsupported provider") || msg.includes("provider is not enabled")) {
    return "Google sign-in isn't turned on yet. Please use your email and password.";
  }
  if (code === "manual_linking_disabled") {
    return "Connecting Google isn't turned on yet. Please try again later.";
  }
  if (code === "identity_already_exists") {
    return "That Google account is already connected to another BizMind account.";
  }
  if (code === "single_identity_not_deletable") {
    return "You can't remove your only way to sign in. Set a password first.";
  }
  if (msg.includes("fetch") || msg.includes("network")) {
    return "Can't reach the server. Check your internet connection and try again.";
  }
  return error?.message || "Something went wrong. Please try again.";
}

/** Messages for ?error=… on the login page (set by /auth/callback). */
export const LINK_ERROR_MESSAGES: Record<string, string> = {
  link_expired: "That email link has expired or was already used. Request a new one below.",
  link_other_browser:
    "Please open the email link in the same browser where you signed up or asked for the email — or request a new link here.",
  link_invalid: "That email link isn't valid. Request a new one below.",
  auth_callback_failed: "We couldn't sign you in with that link. Request a new one below.",
  account_exists: "An account with this email already exists. Log in with Google or with your password — or reset your password if you forgot it.",
  no_account: "No BizMind account uses this email yet. Create one below — it only takes a minute.",
  oauth_failed: "Google sign-in didn't finish (it was cancelled or refused). Try again, or use your email and password.",
};

/** Reads an error Supabase put after "#" (e.g. #error_code=otp_expired) and clears it from the address bar. */
export function readAuthHashError(): string | null {
  if (typeof window === "undefined" || !window.location.hash.includes("error")) return null;
  const params = new URLSearchParams(window.location.hash.slice(1));
  const code = params.get("error_code") ?? params.get("error");
  if (!code) return null;
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  if (code === "otp_expired") return "link_expired";
  if (code === "access_denied") return "link_invalid";
  return "auth_callback_failed";
}
