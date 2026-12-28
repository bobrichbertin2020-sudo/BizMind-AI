import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

/**
 * Every Supabase email link lands here (also reachable as /auth/confirm).
 *  - ?code=…                 default links: works in the same browser that asked for the email
 *  - ?token_hash=…&type=…    links from the custom email templates: work on any device
 * On success the user is signed in and sent to ?next (a same-site path).
 */
const OTP_TYPES: EmailOtpType[] = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const rawNext = searchParams.get("next");
  const fallback = type === "recovery" ? "/auth/reset-password" : "/dashboard/chat";
  const next = rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//") && !rawNext.startsWith("/\\") ? rawNext : fallback;

  const fail = (reason: string) => {
    const url = new URL("/auth/login", origin);
    url.searchParams.set("error", reason);
    return NextResponse.redirect(url);
  };

  // Supabase itself rejected the link (expired, already used…)
  // ?via=google is added by the Google button, so its problems get their own message
  const viaGoogle = searchParams.get("via") === "google";
  const linkError = searchParams.get("error_code") ?? searchParams.get("error");
  if (linkError) {
    if (viaGoogle) {
      console.error("[auth/callback] google:", linkError, searchParams.get("error_description") ?? "");
      return fail("oauth_failed");
    }
    return fail(linkError === "otp_expired" ? "link_expired" : "link_invalid");
  }

  const supabase = await createClient();

  if (tokenHash && type && OTP_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) {
      console.error("[auth/callback] verifyOtp:", error.code ?? error.message);
      return fail(error.code === "otp_expired" ? "link_expired" : "link_invalid");
    }
    return NextResponse.redirect(new URL(next, origin));
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      console.error("[auth/callback] exchangeCode:", error.code ?? error.message);
      // The one-time key for this link lives in the browser that asked for the email
      const otherBrowser = error.code === "bad_code_verifier" || /code verifier/i.test(error.message);
      if (viaGoogle) return fail("oauth_failed");
      return fail(otherBrowser ? "link_other_browser" : "link_expired");
    }
    return NextResponse.redirect(new URL(next, origin));
  }

  // No code in the address: Supabase put the problem after "#", which the login page reads
  return fail("auth_callback_failed");
}
