"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Mail } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button, type ButtonProps } from "@/components/ui/button";
import { authCallbackUrl, friendlyAuthError } from "@/lib/auth/email-links";

const COOLDOWN = 30; // matches smtp_max_frequency set by `npm run auth:configure`

/** Resends the sign-up confirmation email, with a 30-second wait between tries. */
export function ResendEmailButton({ email, startCooldown = false, ...props }: { email: string; startCooldown?: boolean } & ButtonProps) {
  const [pending, setPending] = useState(false);
  const [left, setLeft] = useState(startCooldown ? COOLDOWN : 0);

  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  return (
    <Button
      type="button"
      variant="outline"
      {...props}
      disabled={pending || left > 0 || !email}
      onClick={async () => {
        setPending(true);
        const { error } = await createClient().auth.resend({
          type: "signup",
          email,
          options: { emailRedirectTo: authCallbackUrl("/dashboard/chat") },
        });
        setPending(false);
        if (error) {
          toast.error(friendlyAuthError(error));
          const wait = error.message.match(/after (\d+) seconds?/);
          if (wait) setLeft(Number(wait[1]));
          return;
        }
        toast.success(`We sent a new confirmation email to ${email}`);
        setLeft(COOLDOWN);
      }}
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
      {left > 0 ? `Resend email (${left}s)` : "Resend confirmation email"}
    </Button>
  );
}
