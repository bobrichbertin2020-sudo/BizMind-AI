"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { friendlyAuthError, LINK_ERROR_MESSAGES, readAuthHashError } from "@/lib/auth/email-links";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const schema = z.object({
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

export default function ResetPasswordPage() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  // checking → the reset link signed the user in (ready) or it didn't (invalid)
  const [linkState, setLinkState] = useState<"checking" | "ready" | "invalid">("checking");
  const [linkProblem, setLinkProblem] = useState<string>("link_expired");

  useEffect(() => {
    const fromHash = readAuthHashError();
    // getSession() also finishes signing in from an older-style link (?code=… on this page)
    createClient().auth.getSession().then(({ data }) => {
      if (data.session) setLinkState("ready");
      else {
        if (fromHash) setLinkProblem(fromHash);
        setLinkState("invalid");
      }
    });
  }, []);

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
  });

  const onSubmit = async ({ password }: { password: string; confirmPassword: string }) => {
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password });

    if (error) {
      toast.error(friendlyAuthError(error));
      return;
    }

    toast.success("Password updated! You're signed in.");
    router.push("/dashboard/chat");
    router.refresh();
  };

  if (linkState === "checking") {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Checking your reset link…
      </div>
    );
  }

  if (linkState === "invalid") {
    return (
      <div className="space-y-6 text-center">
        <div className="mx-auto w-14 h-14 bg-amber-100 rounded-full flex items-center justify-center">
          <KeyRound className="h-7 w-7 text-amber-600" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">This reset link can&apos;t be used</h1>
          <p className="text-muted-foreground text-sm">
            {LINK_ERROR_MESSAGES[linkProblem] ?? LINK_ERROR_MESSAGES.link_expired}
          </p>
        </div>
        <div className="space-y-2">
          <Link href="/auth/forgot-password"><Button className="w-full">Send me a new reset link</Button></Link>
          <Link href="/auth/login"><Button variant="ghost" className="w-full">Back to sign in</Button></Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Set new password</h1>
        <p className="text-muted-foreground text-sm">
          Choose a strong password for your account.
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="password">New password</Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              placeholder="••••••••"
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
          <Label htmlFor="confirmPassword">Confirm new password</Label>
          <Input
            id="confirmPassword"
            type="password"
            placeholder="••••••••"
            {...register("confirmPassword")}
          />
          {errors.confirmPassword && (
            <p className="text-xs text-destructive">{errors.confirmPassword.message}</p>
          )}
        </div>

        <div className="flex gap-3">
          <Link href="/auth/login" className="flex-1">
            <Button type="button" variant="outline" className="w-full">Cancel</Button>
          </Link>
          <Button type="submit" className="flex-1" disabled={isSubmitting}>
            {isSubmitting ? (
              <><Loader2 className="h-4 w-4 animate-spin" /> Updating...</>
            ) : (
              "Update password"
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
