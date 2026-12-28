"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Mail } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { authCallbackUrl, friendlyAuthError } from "@/lib/auth/email-links";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { VerifyCodeForm } from "@/components/auth/verify-code-form";

const schema = z.object({
  email: z.string().email("Please enter a valid email address"),
});

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [sent, setSent] = useState<string | null>(null);

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
  });

  const onSubmit = async ({ email }: { email: string }) => {
    const supabase = createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: authCallbackUrl("/auth/reset-password"),
    });

    if (error) {
      toast.error(friendlyAuthError(error));
      return;
    }

    setSent(email);
  };

  if (sent) {
    return (
      <div className="space-y-6 text-center">
        <div className="mx-auto w-14 h-14 bg-brand-100 rounded-full flex items-center justify-center">
          <Mail className="h-7 w-7 text-brand-600" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">Check your email</h1>
          <p className="text-muted-foreground text-sm">
            If an account exists for <strong className="text-foreground">{sent}</strong>, we&apos;ve sent it a
            password reset email. It usually arrives within 15 seconds and expires in 1 hour.
          </p>
        </div>
        <VerifyCodeForm email={sent} type="recovery" onVerified={() => router.push("/auth/reset-password")} />
        <div className="rounded-lg bg-muted/60 p-3 text-left text-xs text-muted-foreground space-y-1">
          <p>• Can&apos;t find it? Look in your <strong>Spam</strong> or <strong>Promotions</strong> folder.</p>
          <p>• Signed up with Google? Use <strong>Continue with Google</strong> instead, or set a password with this email.</p>
        </div>
        <Button variant="outline" className="w-full" onClick={() => setSent(null)}>
          Didn&apos;t get it? Send again
        </Button>
        <Link href="/auth/login">
          <Button variant="outline" className="w-full">
            <ArrowLeft className="h-4 w-4" /> Back to sign in
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Forgot your password?</h1>
        <p className="text-muted-foreground text-sm">
          Enter your email address and we&apos;ll send you a reset link.
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="email">Email address</Label>
          <Input
            id="email"
            type="email"
            placeholder="marie@example.com"
            autoComplete="email"
            {...register("email")}
          />
          {errors.email && (
            <p className="text-xs text-destructive">{errors.email.message}</p>
          )}
        </div>

        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? (
            <><Loader2 className="h-4 w-4 animate-spin" /> Sending reset link...</>
          ) : (
            "Send reset link"
          )}
        </Button>
      </form>

      <Link href="/auth/login">
        <Button variant="ghost" className="w-full">
          <ArrowLeft className="h-4 w-4" /> Back to sign in
        </Button>
      </Link>
    </div>
  );
}
