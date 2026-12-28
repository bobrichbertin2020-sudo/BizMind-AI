import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Check } from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/logo";

export const metadata: Metadata = {
  title: "Authentication",
};

const FACTS = [
  "Find a business idea that fits your budget",
  "Market research, business plan and finances for each idea",
  "English, Kinyarwanda and French",
  "Pay with MTN MoMo or Airtel Money",
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      {/* Left — branding panel */}
      <div className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-brand-700 text-white p-10">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-400/30 blur-3xl" />
        <Link href="/" className="relative flex items-center gap-2 font-bold text-xl">
          <LogoMark size={32} className="ring-1 ring-white/30 rounded-lg" />
          BizMind AI
        </Link>

        <div className="relative space-y-8">
          <div className="space-y-5">
            <LogoMark size={112} className="rounded-[28px] shadow-2xl shadow-black/30 ring-4 ring-white/20" />
            <div>
              <h2 className="text-4xl font-extrabold tracking-tight">BizMind AI</h2>
              <p className="mt-2 text-lg text-brand-100">Your AI business advisor for Rwanda</p>
            </div>
          </div>
          <ul className="space-y-2.5 border-t border-brand-600 pt-6">
            {FACTS.map((f) => (
              <li key={f} className="flex items-center gap-2 text-sm text-brand-50">
                <Check className="h-4 w-4 text-brand-300" /> {f}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-brand-300 text-xs">
          © {new Date().getFullYear()} BizMind AI. All rights reserved.
        </p>
      </div>

      {/* Right — form panel */}
      <div className="relative flex flex-col items-center justify-center p-6 lg:p-10">
        <Link
          href="/"
          className="absolute left-2 top-2 lg:left-6 lg:top-6 inline-flex items-center gap-1.5 rounded-md px-2 py-2.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to home
        </Link>
        <div className="lg:hidden mb-8 mt-8">
          <Link href="/" aria-label="BizMind AI home" className="inline-flex min-h-11 items-center"><Logo size={36} /></Link>
        </div>
        <div className="w-full max-w-md">{children}</div>
      </div>
    </div>
  );
}
