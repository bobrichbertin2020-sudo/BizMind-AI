"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Brain, ArrowRight, ArrowLeft, Loader2, Check } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Database } from "@/types/database";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

const TOTAL_STEPS = 4;

const step1Schema = z.object({
  fullName: z.string().min(2, "Name must be at least 2 characters"),
  phone: z.string().optional(),
});

const step2Schema = z.object({
  countryCode: z.string().min(2, "Please select a country"),
  language: z.string().min(2, "Please select a language"),
});

const step3Schema = z.object({
  businessGoal: z.string().min(1, "Please select your primary goal"),
});

type Step1 = z.infer<typeof step1Schema>;
type Step2 = z.infer<typeof step2Schema>;
type Step3 = z.infer<typeof step3Schema>;

const BUSINESS_GOALS = [
  { value: "start_business", label: "Start a new business", icon: "🚀" },
  { value: "grow_existing", label: "Grow an existing business", icon: "📈" },
  { value: "research_market", label: "Research market opportunities", icon: "🔍" },
  { value: "build_plan", label: "Build a business plan", icon: "📋" },
  { value: "manage_operations", label: "Manage daily operations", icon: "⚙️" },
];

const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "rw", label: "Kinyarwanda" },
  { value: "fr", label: "Français" },
];

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [data, setData] = useState<{ fullName?: string; phone?: string; countryCode?: string; language?: string; businessGoal?: string }>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const step1Form = useForm<Step1>({ resolver: zodResolver(step1Schema), defaultValues: { fullName: data.fullName, phone: data.phone } });
  const step2Form = useForm<Step2>({ resolver: zodResolver(step2Schema), defaultValues: { countryCode: data.countryCode || "RW", language: data.language || "en" } });
  const step3Form = useForm<Step3>({ resolver: zodResolver(step3Schema), defaultValues: { businessGoal: data.businessGoal } });

  const handleStep1 = step1Form.handleSubmit((values) => {
    setData((prev) => ({ ...prev, ...values }));
    setStep(2);
  });

  const handleStep2 = step2Form.handleSubmit((values) => {
    setData((prev) => ({ ...prev, ...values }));
    setStep(3);
  });

  const handleStep3 = step3Form.handleSubmit((values) => {
    setData((prev) => ({ ...prev, ...values }));
    setStep(4);
  });

  const handleFinish = async () => {
    setIsSubmitting(true);
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const { error } = await supabase
        .from("profiles")
        .update({
          full_name: data.fullName,
          phone: data.phone || null,
          country_code: data.countryCode,
          language: data.language || "en",
          onboarding_completed: true,
          updated_at: new Date().toISOString(),
        } as Database["public"]["Tables"]["profiles"]["Update"])
        .eq("id", user.id);

      if (error) throw error;

      toast.success("Welcome to BizMind AI!");
      router.push("/dashboard/chat");
    } catch (err) {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-8">
        {/* Logo */}
        <div className="flex items-center gap-2 font-bold text-xl text-brand-700">
          <Brain className="h-7 w-7" />
          BizMind AI
        </div>

        {/* Progress */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Step {step} of {TOTAL_STEPS}</span>
            <span className="text-muted-foreground">{Math.round((step / TOTAL_STEPS) * 100)}% complete</span>
          </div>
          <Progress value={(step / TOTAL_STEPS) * 100} className="h-2" />
        </div>

        {/* Step 1 — Personal info */}
        {step === 1 && (
          <div className="space-y-6 animate-fade-in">
            <div>
              <h2 className="text-xl font-bold">Tell us about yourself</h2>
              <p className="text-muted-foreground text-sm mt-1">
                We&apos;ll use this to personalize your experience.
              </p>
            </div>
            <form onSubmit={handleStep1} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="fullName">Full name</Label>
                <Input id="fullName" placeholder="Marie Uwimana" {...step1Form.register("fullName")} />
                {step1Form.formState.errors.fullName && (
                  <p className="text-xs text-destructive">{step1Form.formState.errors.fullName.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="phone">Phone number <span className="text-muted-foreground">(optional)</span></Label>
                <Input id="phone" type="tel" placeholder="+250 7XX XXX XXX" {...step1Form.register("phone")} />
              </div>
              <Button type="submit" className="w-full">
                Continue <ArrowRight className="h-4 w-4" />
              </Button>
            </form>
          </div>
        )}

        {/* Step 2 — Location & language */}
        {step === 2 && (
          <div className="space-y-6 animate-fade-in">
            <div>
              <h2 className="text-xl font-bold">Where are you based?</h2>
              <p className="text-muted-foreground text-sm mt-1">
                We&apos;ll show you relevant market data and regulations.
              </p>
            </div>
            <form onSubmit={handleStep2} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Country</Label>
                <div className="grid grid-cols-1 gap-2">
                  {[{ code: "RW", name: "Rwanda", emoji: "🇷🇼", active: true }].map((c) => (
                    <label
                      key={c.code}
                      className={cn(
                        "flex items-center gap-3 p-3 border rounded-lg cursor-pointer transition-colors",
                        step2Form.watch("countryCode") === c.code
                          ? "border-primary bg-primary/5"
                          : "hover:bg-muted"
                      )}
                    >
                      <input
                        type="radio"
                        value={c.code}
                        className="sr-only"
                        {...step2Form.register("countryCode")}
                      />
                      <span className="text-2xl">{c.emoji}</span>
                      <div>
                        <div className="font-medium">{c.name}</div>
                        {c.active && <div className="text-xs text-brand-600">Fully supported</div>}
                      </div>
                      {step2Form.watch("countryCode") === c.code && (
                        <Check className="ml-auto h-4 w-4 text-primary" />
                      )}
                    </label>
                  ))}
                  <p className="text-xs text-muted-foreground px-1">More countries coming soon: Kenya, Uganda, Tanzania</p>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Preferred language</Label>
                <div className="flex gap-2">
                  {LANGUAGES.map((l) => (
                    <label
                      key={l.value}
                      className={cn(
                        "flex-1 text-center py-2 px-3 border rounded-lg cursor-pointer text-sm transition-colors",
                        step2Form.watch("language") === l.value
                          ? "border-primary bg-primary/5 font-medium text-primary"
                          : "hover:bg-muted"
                      )}
                    >
                      <input type="radio" value={l.value} className="sr-only" {...step2Form.register("language")} />
                      {l.label}
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" className="flex-1" onClick={() => setStep(1)}>
                  <ArrowLeft className="h-4 w-4" /> Back
                </Button>
                <Button type="submit" className="flex-1">
                  Continue <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </form>
          </div>
        )}

        {/* Step 3 — Goal */}
        {step === 3 && (
          <div className="space-y-6 animate-fade-in">
            <div>
              <h2 className="text-xl font-bold">What&apos;s your primary goal?</h2>
              <p className="text-muted-foreground text-sm mt-1">
                This helps us tailor your dashboard and recommendations.
              </p>
            </div>
            <form onSubmit={handleStep3} className="space-y-4">
              <div className="space-y-2">
                {BUSINESS_GOALS.map((g) => (
                  <label
                    key={g.value}
                    className={cn(
                      "flex items-center gap-3 p-3 border rounded-lg cursor-pointer transition-colors",
                      step3Form.watch("businessGoal") === g.value
                        ? "border-primary bg-primary/5"
                        : "hover:bg-muted"
                    )}
                  >
                    <input type="radio" value={g.value} className="sr-only" {...step3Form.register("businessGoal")} />
                    <span className="text-xl">{g.icon}</span>
                    <span className="font-medium text-sm">{g.label}</span>
                    {step3Form.watch("businessGoal") === g.value && (
                      <Check className="ml-auto h-4 w-4 text-primary" />
                    )}
                  </label>
                ))}
              </div>
              {step3Form.formState.errors.businessGoal && (
                <p className="text-xs text-destructive">{step3Form.formState.errors.businessGoal.message}</p>
              )}
              <div className="flex gap-2">
                <Button type="button" variant="outline" className="flex-1" onClick={() => setStep(2)}>
                  <ArrowLeft className="h-4 w-4" /> Back
                </Button>
                <Button type="submit" className="flex-1">
                  Continue <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </form>
          </div>
        )}

        {/* Step 4 — Confirmation */}
        {step === 4 && (
          <div className="space-y-6 animate-fade-in text-center">
            <div className="mx-auto w-16 h-16 bg-brand-100 rounded-full flex items-center justify-center">
              <Check className="h-8 w-8 text-brand-600" />
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-bold">You&apos;re all set, {data.fullName?.split(" ")[0]}!</h2>
              <p className="text-muted-foreground text-sm">
                Your BizMind AI workspace is ready. Let&apos;s start building your business intelligence.
              </p>
            </div>
            <div className="text-left space-y-2 bg-muted/50 rounded-lg p-4">
              <p className="text-sm font-medium">Your profile summary:</p>
              <ul className="text-sm text-muted-foreground space-y-1">
                <li>📍 Country: Rwanda</li>
                <li>🎯 Goal: {BUSINESS_GOALS.find(g => g.value === data.businessGoal)?.label}</li>
                <li>🌐 Language: {LANGUAGES.find(l => l.value === data.language)?.label}</li>
              </ul>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="flex-1" onClick={() => setStep(3)}>
                <ArrowLeft className="h-4 w-4" /> Back
              </Button>
              <Button className="flex-1" onClick={handleFinish} disabled={isSubmitting}>
                {isSubmitting ? (
                  <><Loader2 className="h-4 w-4 animate-spin" /> Setting up...</>
                ) : (
                  <>Go to Dashboard <ArrowRight className="h-4 w-4" /></>
                )}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
