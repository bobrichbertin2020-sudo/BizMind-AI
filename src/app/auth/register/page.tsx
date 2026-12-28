"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Eye, EyeOff, Loader2, MailCheck, UserCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { authCallbackUrl, friendlyAuthError } from "@/lib/auth/email-links";
import { ResendEmailButton } from "@/components/auth/resend-email-button";
import { GoogleButton, OrDivider } from "@/components/auth/google-button";
import { VerifyCodeForm } from "@/components/auth/verify-code-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";

const schema = z.object({
  fullName: z.string().min(2, "Name must be at least 2 characters"),
  email: z.string().email("Please enter a valid email address"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[0-9]/, "Password must contain at least one number"),
  confirmPassword: z.string(),
}).refine((d) => d.password === d.confirmPassword, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
});

type FormValues = z.infer<typeof schema>;

export default function RegisterPage() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [existing, setExisting] = useState<string | null>(null);
  // ?error=no_account: "Log in with Google" was used with an email that has no account yet
  const [noAccount, setNoAccount] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("error") === "no_account") setNoAccount(true);
  }, []);

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
  });

  const onSubmit = async (values: FormValues) => {
    const supabase = createClient();
    const { data, error } = await supabase.auth.signUp({
      email: values.email,
      password: values.password,
      options: {
        data: { full_name: values.fullName },
        emailRedirectTo: authCallbackUrl("/dashboard/chat"),
      },
    });

    if (error) {
      toast.error(friendlyAuthError(error));
      return;
    }

    // Email confirmation switched off in Supabase: the user is signed in already
    if (data.session) {
      toast.success("Welcome to BizMind!");
      router.push("/dashboard/chat");
      router.refresh();
      return;
    }

    // Supabase hides existing accounts: it "succeeds" but sends nothing and returns no identities
    if (data.user && (data.user.identities?.length ?? 0) === 0) {
      setExisting(values.email);
      return;
    }

    setSentTo(values.email);
  };

  if (existing) {
    return (
      <div className="space-y-6 text-center">
        <div className="mx-auto w-14 h-14 bg-amber-100 rounded-full flex items-center justify-center">
          <UserCheck className="h-7 w-7 text-amber-600" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">This account already exists</h1>
          <p className="text-muted-foreground text-sm">
            <strong className="text-foreground">{existing}</strong> already has a BizMind account, and each email can
            have only one. Log in, or reset your password if you forgot it.
          </p>
          <p className="text-muted-foreground text-xs">
            Created your account with Google? Use <strong>Log in with Google</strong>. Never confirmed the email? Get a
            new confirmation email below.
          </p>
        </div>
        <div className="space-y-2">
          <Link href="/auth/login"><Button className="w-full">Log in</Button></Link>
          <GoogleButton mode="login" />
          <Link href="/auth/forgot-password"><Button variant="outline" className="w-full">Forgot password</Button></Link>
          <ResendEmailButton email={existing} variant="ghost" className="w-full" />
        </div>
        <button onClick={() => setExisting(null)} className="text-xs text-muted-foreground hover:text-foreground underline">
          Use a different email
        </button>
      </div>
    );
  }

  if (sentTo) {
    return (
      <div className="space-y-6 text-center">
        <div className="mx-auto w-14 h-14 bg-brand-100 rounded-full flex items-center justify-center">
          <MailCheck className="h-7 w-7 text-brand-600" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">Check your email</h1>
          <p className="text-muted-foreground text-sm">
            We sent an email to <strong className="text-foreground">{sentTo}</strong>. It usually arrives within
            15 seconds. Click the button in it, or type its code here.
          </p>
        </div>
        <VerifyCodeForm
          email={sentTo}
          type="email"
          onVerified={() => {
            toast.success("Email confirmed. Welcome to BizMind!");
            router.push("/dashboard/chat");
            router.refresh();
          }}
        />
        <div className="rounded-lg bg-muted/60 p-3 text-left text-xs text-muted-foreground space-y-1">
          <p>• Can&apos;t find it? Look in your <strong>Spam</strong> or <strong>Promotions</strong> folder.</p>
          <p>• Check that the address above is spelled right.</p>
        </div>
        <div className="space-y-2">
          <ResendEmailButton email={sentTo} startCooldown className="w-full" />
          <Link href="/auth/login"><Button variant="ghost" className="w-full">Go to sign in</Button></Link>
        </div>
        <button onClick={() => setSentTo(null)} className="text-xs text-muted-foreground hover:text-foreground underline">
          Wrong email? Sign up again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Create your account</h1>
        <p className="text-muted-foreground text-sm">
          Already have an account?{" "}
          <Link href="/auth/login" className="text-primary font-medium hover:underline">
            Sign in
          </Link>
        </p>
      </div>

      {noAccount && (
        <Alert>
          <AlertDescription className="space-y-1">
            <p className="font-medium">No BizMind account uses that Google email yet.</p>
            <p className="text-xs">Create your account below with Google or with your email. It only takes a minute.</p>
          </AlertDescription>
        </Alert>
      )}

      <GoogleButton mode="signup" />
      <OrDivider />

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="fullName">Full name</Label>
          <Input
            id="fullName"
            placeholder="Marie Uwimana"
            autoComplete="name"
            {...register("fullName")}
          />
          {errors.fullName && (
            <p className="text-xs text-destructive">{errors.fullName.message}</p>
          )}
        </div>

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
          <Label htmlFor="password">Password</Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              placeholder="••••••••"
              autoComplete="new-password"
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

        <div className="space-y-1.5">
          <Label htmlFor="confirmPassword">Confirm password</Label>
          <div className="relative">
            <Input
              id="confirmPassword"
              type={showConfirm ? "text" : "password"}
              placeholder="••••••••"
              autoComplete="new-password"
              className="pr-10"
              {...register("confirmPassword")}
            />
            <button
              type="button"
              className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground" aria-label="Show or hide password"
              onClick={() => setShowConfirm(!showConfirm)}
            >
              {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.confirmPassword && (
            <p className="text-xs text-destructive">{errors.confirmPassword.message}</p>
          )}
        </div>

        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? (
            <><Loader2 className="h-4 w-4 animate-spin" /> Creating account...</>
          ) : (
            "Create account"
          )}
        </Button>
      </form>

      <p className="text-xs text-muted-foreground text-center">
        By creating an account, you agree to our{" "}
        <Link href="/terms" className="underline hover:text-foreground">Terms of Service</Link>{" "}
        and{" "}
        <Link href="/privacy" className="underline hover:text-foreground">Privacy Policy</Link>.
      </p>
    </div>
  );
}
