import Link from "next/link";
import {
  ArrowRight, Check, Lightbulb, TrendingUp,
  FileText, Calculator, MessageSquare, Store, Shield,
  Zap, Globe
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Logo, LogoMark } from "@/components/brand/logo";
import { createServiceClient } from "@/lib/supabase/service";
import { isBillingEnabled } from "@/lib/billing/switch";

// The payments switch (Admin → Billing) decides whether prices are shown; re-checked every minute
export const revalidate = 60;

const FREE_INCLUDES = [
  "AI business advisor in Kinyarwanda, English and French",
  "Business ideas with a full workspace for each one",
  "Business profiles, sales and inventory",
  "Market research for Rwanda",
  "Business plans and financial calculator",
];

const FEATURES = [
  {
    icon: Lightbulb,
    title: "Business Discovery",
    description: "AI analyzes your capital, skills, and location to surface the most viable business opportunities in Rwanda.",
    color: "text-yellow-600",
    bg: "bg-yellow-50 dark:bg-yellow-950/50",
  },
  {
    icon: TrendingUp,
    title: "Market Intelligence",
    description: "Real market data on competitors, pricing, demand, and economic conditions across all Rwandan industries.",
    color: "text-blue-600",
    bg: "bg-blue-50 dark:bg-blue-950/50",
  },
  {
    icon: FileText,
    title: "Business Plan Generator",
    description: "Generate investor-ready plans with executive summaries, financial projections, and risk assessments.",
    color: "text-purple-600",
    bg: "bg-purple-50 dark:bg-purple-950/50",
  },
  {
    icon: Calculator,
    title: "Financial Intelligence",
    description: "Deterministic calculators for startup costs, revenue forecasts, break-even analysis, and cash flow.",
    color: "text-green-600",
    bg: "bg-green-50 dark:bg-green-950/50",
  },
  {
    icon: Store,
    title: "Business Management",
    description: "Track sales, expenses, inventory, customers, and employees from a single dashboard.",
    color: "text-orange-600",
    bg: "bg-orange-50 dark:bg-orange-950/50",
  },
  {
    icon: MessageSquare,
    title: "AI Business Advisor",
    description: "24/7 intelligent advisor that understands your business, industry, and goals to give personalized recommendations.",
    color: "text-brand-600",
    bg: "bg-brand-50 dark:bg-brand-950/50",
  },
];

const PLANS = [
  {
    name: "Free",
    price: "RWF 0",
    period: "/month",
    description: "Get started with the basics",
    features: ["3 business ideas (lifetime)", "Basic market research", "1 business profile", "AI advisor (10 messages/day)"],
    cta: "Start Free",
    href: "/auth/register",
    highlight: false,
  },
  {
    name: "Starter",
    price: "RWF 5,000",
    period: "/month",
    description: "For early-stage entrepreneurs",
    features: ["Unlimited business discovery", "Full market research", "3 business profiles", "100 AI messages/day", "Business plan generator", "Financial calculator"],
    cta: "Start Free Trial",
    href: "/auth/register?plan=starter",
    highlight: false,
  },
  {
    name: "Professional",
    price: "RWF 15,000",
    period: "/month",
    description: "For growing businesses",
    features: ["Everything in Starter", "10 business profiles", "Competitor analysis", "Advanced forecasts", "500 AI messages/day", "Business management suite", "PDF export"],
    cta: "Start Free Trial",
    href: "/auth/register?plan=professional",
    highlight: true,
  },
  {
    name: "Business",
    price: "RWF 40,000",
    period: "/month",
    description: "For multi-business operators",
    features: ["Everything in Professional", "Unlimited businesses", "Team collaboration", "Research API access", "Unlimited AI messages", "Dedicated account manager"],
    cta: "Contact Sales",
    href: "/contact",
    highlight: false,
  },
];


export default async function LandingPage() {
  const billingOn = await isBillingEnabled(createServiceClient());
  return (
    <div className="min-h-screen bg-background">
      {/* Nav */}
      <nav className="sticky top-0 z-50 border-b bg-background/95 backdrop-blur">
        <div className="container mx-auto flex h-16 items-center justify-between px-4">
          <Link href="/" aria-label="BizMind AI home">
            <Logo size={32} />
          </Link>
          <div className="hidden md:flex items-center gap-6 text-sm">
            <Link href="#features" className="text-muted-foreground hover:text-foreground transition-colors">Features</Link>
            {billingOn && <Link href="#pricing" className="text-muted-foreground hover:text-foreground transition-colors">Pricing</Link>}
          </div>
          <div className="flex items-center gap-1 sm:gap-2">
            <Link href="/auth/login">
              <Button variant="ghost" size="sm" className="px-2.5 sm:px-3">Sign in</Button>
            </Link>
            <Link href="/auth/register">
              <Button size="sm" className="px-3">
                <span className="sm:hidden">Start free</span>
                <span className="hidden sm:inline">Get started free</span>
              </Button>
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero: big logo on a soft green glow, one short line, two buttons */}
      <section className="relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          {/* Smaller, softer glow on phones: big blurs are slow on low-end Android */}
          <div className="absolute left-1/2 top-1/2 h-[320px] w-[320px] md:h-[560px] md:w-[560px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-400/25 blur-2xl md:blur-3xl dark:bg-brand-600/20" />
          <div className="absolute inset-0 [background-image:radial-gradient(theme(colors.brand.600/0.16)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_70%)]" />
        </div>
        <div className="container mx-auto px-4 py-20 md:py-28 flex flex-col items-center text-center">
          <div className="rounded-[28px] md:rounded-[40px] shadow-2xl shadow-brand-700/30 ring-8 ring-white/60 dark:ring-white/5">
            <LogoMark size={160} className="h-28 w-28 md:h-40 md:w-40" />
          </div>
          <h1 className="mt-8 text-5xl md:text-7xl font-extrabold tracking-tight">
            BizMind <span className="text-brand-600">AI</span>
          </h1>
          <p className="mt-4 text-lg md:text-xl text-muted-foreground">
            Your AI business advisor for Rwanda
          </p>
          <div className="mt-10 flex flex-col sm:flex-row gap-3 justify-center w-full sm:w-auto">
            <Link href="/auth/register">
              <Button size="lg" className="w-full sm:w-auto text-base px-8">
                Start for free <ArrowRight className="h-5 w-5" />
              </Button>
            </Link>
            <Link href="#features">
              <Button size="lg" variant="outline" className="w-full sm:w-auto text-base bg-background/70">
                See features
              </Button>
            </Link>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">{billingOn ? "Pay with MTN MoMo or Airtel Money" : "Free to use: no payment needed"}</p>
        </div>
      </section>

      <Separator />

      {/* Features */}
      <section id="features" className="container mx-auto px-4 py-20">
        <div className="text-center mb-12">
          <h2 className="text-3xl font-bold tracking-tight">Everything you need to build a successful business</h2>
          <p className="text-muted-foreground mt-3 max-w-xl mx-auto">
            From the first idea to daily operations — BizMind AI supports every stage of your business journey.
          </p>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {FEATURES.map((f) => (
            <Card key={f.title} className="hover:shadow-md transition-shadow">
              <CardContent className="p-6 space-y-4">
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${f.bg}`}>
                  <f.icon className={`h-6 w-6 ${f.color}`} />
                </div>
                <div>
                  <h3 className="font-semibold text-base">{f.title}</h3>
                  <p className="text-sm text-muted-foreground mt-2 leading-relaxed">{f.description}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* AI self-improving callout */}
        <div className="mt-12 rounded-2xl bg-gradient-to-r from-brand-600 to-brand-700 p-8 text-white">
          <div className="max-w-3xl mx-auto flex flex-col md:flex-row items-start gap-6">
            <div className="w-14 h-14 bg-white/20 rounded-xl flex items-center justify-center shrink-0">
              <Zap className="h-7 w-7 text-white" />
            </div>
            <div>
              <h3 className="text-xl font-bold">Self-Improving AI — Gets Smarter Every Day</h3>
              <p className="mt-2 text-brand-100 leading-relaxed">
                BizMind AI continuously learns from approved research sources, government publications,
                and market data. The more you use it, the more precisely it understands your industry
                and market. All knowledge updates are human-approved before reaching production.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                {["Continuous market research", "Feedback learning", "Owner-controlled updates", "Safe rollbacks"].map((tag) => (
                  <span key={tag} className="text-xs bg-white/20 rounded-full px-3 py-1">{tag}</span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <Separator />

      {billingOn ? (
        // Pricing (payments on)
        <section id="pricing" className="container mx-auto px-4 py-20">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold tracking-tight">Simple, transparent pricing</h2>
            <p className="text-muted-foreground mt-3">Pay with MTN Mobile Money or Airtel Money. Cancel anytime.</p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-6xl mx-auto">
            {PLANS.map((plan) => (
              <div
                key={plan.name}
                className={`relative rounded-xl border p-6 space-y-4 ${
                  plan.highlight
                    ? "border-brand-500 bg-brand-50 dark:bg-brand-950/30 shadow-lg shadow-brand-100 dark:shadow-brand-900/20"
                    : "bg-card"
                }`}
              >
                {plan.highlight && (
                  <Badge className="absolute -top-3 left-1/2 -translate-x-1/2 bg-brand-600 text-white">
                    Most Popular
                  </Badge>
                )}
                <div>
                  <h3 className="font-bold text-lg">{plan.name}</h3>
                  <p className="text-muted-foreground text-sm">{plan.description}</p>
                </div>
                <div>
                  <span className="text-3xl font-extrabold">{plan.price}</span>
                  <span className="text-muted-foreground text-sm">{plan.period}</span>
                </div>
                <ul className="space-y-2">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm">
                      <Check className="h-4 w-4 text-brand-600 mt-0.5 shrink-0" />
                      {f}
                    </li>
                  ))}
                </ul>
                <Link href={plan.href}>
                  <Button
                    className="w-full"
                    variant={plan.highlight ? "default" : "outline"}
                  >
                    {plan.cta}
                  </Button>
                </Link>
              </div>
            ))}
          </div>
        </section>
      ) : (
        // Free for everyone (payments off)
        <section id="free" className="container mx-auto px-4 py-20">
          <div className="mx-auto max-w-2xl rounded-xl border border-brand-500 bg-brand-50 p-6 text-center shadow-lg shadow-brand-100 dark:bg-brand-950/30 dark:shadow-brand-900/20 sm:p-8">
            <Badge className="bg-brand-600 text-white">Free</Badge>
            <h2 className="mt-4 text-3xl font-bold tracking-tight">BizMind AI is free to use</h2>
            <p className="mt-3 text-muted-foreground">Every feature, for everyone. No payment, no card, no limits to worry about.</p>
            <ul className="mx-auto mt-6 max-w-md space-y-2 text-left">
              {FREE_INCLUDES.map((f) => (
                <li key={f} className="flex items-start gap-2 text-sm">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                  {f}
                </li>
              ))}
            </ul>
            <Link href="/auth/register" className="mt-6 inline-block">
              <Button size="lg">
                Create free account
                <ArrowRight className="h-5 w-5" />
              </Button>
            </Link>
          </div>
        </section>
      )}

      <Separator />

      {/* Trust signals */}
      <section className="container mx-auto px-4 py-16">
        <div className="grid md:grid-cols-3 gap-8 max-w-3xl mx-auto text-center">
          {[
            { icon: Shield, title: "Bank-grade Security", desc: "Row-level security, encrypted data, and strict access controls." },
            { icon: Globe, title: "Built for Rwanda", desc: "Local regulations, RDB compliance, and RWF pricing built in." },
            billingOn
              ? { icon: Zap, title: "Mobile Money Payments", desc: "Pay with MTN MoMo or Airtel Money — no bank card required." }
              : { icon: Zap, title: "Free to Use", desc: "Every feature is free while we grow. No payment, no card." },
          ].map((item) => (
            <div key={item.title} className="space-y-3">
              <div className="w-12 h-12 bg-brand-50 rounded-xl flex items-center justify-center mx-auto">
                <item.icon className="h-6 w-6 text-brand-600" />
              </div>
              <h3 className="font-semibold">{item.title}</h3>
              <p className="text-sm text-muted-foreground">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="bg-brand-700 text-white">
        <div className="container mx-auto px-4 py-20 text-center space-y-6">
          <h2 className="text-3xl md:text-4xl font-extrabold">
            Start building your business today
          </h2>
          <p className="text-brand-100 max-w-xl mx-auto">
            Join thousands of Rwandan entrepreneurs using BizMind AI to discover opportunities,
            build plans, and grow profitable businesses.
          </p>
          <Link href="/auth/register">
            <Button size="lg" variant="secondary" className="text-base px-8">
              Create free account
              <ArrowRight className="h-5 w-5" />
            </Button>
          </Link>
          <p className="text-xs text-brand-200">{billingOn ? "No credit card required · MTN MoMo & Airtel Money accepted" : "Free to use · No payment needed"}</p>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t">
        <div className="container mx-auto px-4 py-8">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <Logo size={24} textClassName="text-base" />
            <p className="text-xs text-muted-foreground">
              © {new Date().getFullYear()} BizMind AI. Made with ❤️ for African entrepreneurs.
            </p>
            <div className="flex gap-2 text-xs text-muted-foreground">
              <Link href="/privacy" className="px-2 py-2.5 hover:text-foreground">Privacy</Link>
              <Link href="/terms" className="px-2 py-2.5 hover:text-foreground">Terms</Link>
              <Link href="/contact" className="px-2 py-2.5 hover:text-foreground">Contact</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
