"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { friendlyAuthError } from "@/lib/auth/email-links";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Lets the user type the 6-digit code from the email instead of clicking the link, so it works even
 * when their email app opens links in a different browser. "email" = confirm sign-up, "recovery" =
 * reset password. On success the user is signed in.
 */
export function VerifyCodeForm({ email, type, onVerified }: {
  email: string;
  type: "email" | "recovery";
  onVerified: () => void;
}) {
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <form
      className="space-y-2 text-left"
      onSubmit={async (e) => {
        e.preventDefault();
        if (code.length < 6) return; // Supabase codes are 6–10 digits
        setPending(true);
        const { error } = await createClient().auth.verifyOtp({ email, token: code, type });
        if (error) {
          setPending(false);
          toast.error(friendlyAuthError(error));
          return;
        }
        onVerified();
      }}
    >
      <Label htmlFor="otp-code">Or type the code from the email</Label>
      <div className="flex gap-2">
        <Input
          id="otp-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="123456"
          maxLength={10}
          className="text-center text-lg tracking-[0.4em] font-mono"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        />
        <Button type="submit" disabled={pending || code.length < 6}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verify"}
        </Button>
      </div>
    </form>
  );
}
