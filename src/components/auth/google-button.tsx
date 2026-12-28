"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { authCallbackUrl, friendlyAuthError } from "@/lib/auth/email-links";
import { Button } from "@/components/ui/button";

/** Turned on with NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true once Google is set up in Supabase. */
export const GOOGLE_AUTH_ENABLED = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true";

export function GoogleIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.57-5.17 3.57-8.81Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.11A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.29 14.28A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.28V6.61H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4.01-3.11Z" />
      <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4.01 3.11C6.23 6.88 8.88 4.77 12 4.77Z" />
    </svg>
  );
}

/**
 * Sends the user to Google; they come back through /auth/callback.
 * mode "signup" (Get started free) creates new accounts only; mode "login" (Sign in) only signs in
 * existing accounts. One email = one account (checked in the callback).
 */
export function GoogleButton({ mode, next = "/auth/continue" }: { mode: "signup" | "login"; next?: string }) {
  const label = mode === "login" ? "Log in with Google" : "Continue with Google";
  const [pending, setPending] = useState(false);
  if (!GOOGLE_AUTH_ENABLED) return null;

  return (
    <Button
      type="button"
      variant="outline"
      className="w-full"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        const { error } = await createClient().auth.signInWithOAuth({
          provider: "google",
          options: {
            redirectTo: `${authCallbackUrl(next)}&via=google&intent=${mode}`,
            queryParams: { prompt: "select_account" }, // let people pick which Google account
          },
        });
        // On success the browser is already leaving for Google
        if (error) {
          setPending(false);
          toast.error(friendlyAuthError(error));
        }
      }}
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleIcon />}
      {label}
    </Button>
  );
}

/** "or" line between the Google button and the email form. */
export function OrDivider({ text = "or use your email" }: { text?: string }) {
  if (!GOOGLE_AUTH_ENABLED) return null;
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      {text}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
