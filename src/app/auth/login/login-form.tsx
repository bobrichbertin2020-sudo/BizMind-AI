"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { isStaffRole } from "@/lib/admin/permissions";
import { friendlyAuthError, LINK_ERROR_MESSAGES, readAuthHashError } from "@/lib/auth/email-links";
import { ResendEmailButton } from "@/components/auth/resend-email-button";
import { GoogleButton, OrDivider } from "@/components/auth/google-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";

const schema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

type FormValues = z.infer<typeof schema>;

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  // Only allow same-site paths (blocks "//evil.com" style open redirects)
  const requested = searchParams.get("redirectedFrom");
  const redirectedFrom = requested && requested.startsWith("/") && !requested.startsWith("//") ? requested : null;
  const justRegistered = searchParams.get("registered") === "true";
  const [linkError, setLinkError] = useState<string | null>(searchParams.get("error"));
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);

  // Supabase reports expired/used links after "#", which only the browser can see
  useEffect(() => {
    const fromHash = readAuthHashError();
    if (fromHash) setLinkError(fromHash);
  }, []);

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
  });

  const onSubmit = async (values: FormValues) => {
    setUnconfirmed(null);
    const supabase = createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: values.email,
      password: values.password,
    });

    if (error) {
      if (error.code === "email_not_confirmed" || /email not confirmed/i.test(error.message)) {
        setUnconfirmed(values.email);
      } else {
        toast.error(friendlyAuthError(error));
      }
      return;
    }

    // Staff land in the admin portal; everyone else goes straight to the chat.
    let destination = redirectedFrom;
    if (!destination) {
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).single();
      destination = isStaffRole(profile?.role) ? "/admin" : "/dashboard/chat";
    }

    toast.success("Welcome back!");
    router.push(destination);
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Welcome back</h1>
        <p className="text-muted-foreground text-sm">
          Don&apos;t have an account?{" "}
          <Link href="/auth/register" className="text-primary font-medium hover:underline">
            Sign up free
          </Link>
        </p>
      </div>

      {linkError === "account_exists" && (
        <Alert>
          <AlertDescription className="space-y-1">
            <p className="font-medium">This email already has a BizMind account.</p>
            <p className="text-xs">
              Log in below with Google or your password.{" "}
              <Link href="/auth/forgot-password" className="underline font-medium">Forgot your password?</Link>
            </p>
          </AlertDescription>
        </Alert>
      )}

      {linkError && linkError !== "account_exists" && (
        <Alert variant="destructive">
          <AlertDescription className="space-y-2">
            <p>{LINK_ERROR_MESSAGES[linkError] ?? LINK_ERROR_MESSAGES.auth_callback_failed}</p>
            <p className="text-xs">
              Need a new confirmation email? Try signing in below and we&apos;ll offer to resend it.{" "}
              Forgot your password? <Link href="/auth/forgot-password" className="underline font-medium">Get a new reset link</Link>.
            </p>
          </AlertDescription>
        </Alert>
      )}

      {unconfirmed && (
        <Alert>
          <AlertDescription className="space-y-3">
            <p>
              Please confirm your email first. We sent a link to <strong>{unconfirmed}</strong>. Check your inbox and
              your <strong>Spam</strong> folder.
            </p>
            <ResendEmailButton email={unconfirmed} size="sm" />
          </AlertDescription>
        </Alert>
      )}

      {justRegistered && (
        <Alert variant="success">
          <AlertDescription>
            Account created! Please check your email and verify your address before signing in.
          </AlertDescription>
        </Alert>
      )}

      <GoogleButton mode="login" next={redirectedFrom ?? "/auth/continue"} />
      <OrDivider />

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

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link
              href="/auth/forgot-password"
              className="inline-block text-xs text-muted-foreground hover:text-foreground hover:underline py-2.5 -my-2.5"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              placeholder="••••••••"
              autoComplete="current-password"
              className="pr-10"
              {...register("password")}
            />
            <button
              type="button"
              className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground" aria-label="Show or hide password"
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.password && (
            <p className="text-xs text-destructive">{errors.password.message}</p>
          )}
        </div>

        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? (
            <><Loader2 className="h-4 w-4 animate-spin" /> Signing in...</>
          ) : (
            "Sign in"
          )}
        </Button>
      </form>
    </div>
  );
}
