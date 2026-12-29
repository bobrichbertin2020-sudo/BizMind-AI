"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import {
  ArrowLeft, Bell, Building2, CreditCard, Database, FlaskConical,
  LayoutDashboard, ScrollText, Sparkles, Users, X,
} from "lucide-react";
import type { Profile } from "@/types/database";
import { DashboardHeader } from "@/components/dashboard/header";
import { can, roleLabel, type Permission } from "@/lib/admin/permissions";
import { cn } from "@/lib/utils";
import { LogoMark } from "@/components/brand/logo";

const NAV: { href: string; label: string; icon: React.ElementType; permission: Permission }[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, permission: "overview.view" },
  { href: "/admin/users", label: "Users & Roles", icon: Users, permission: "users.view" },
  { href: "/admin/businesses", label: "Businesses & Orgs", icon: Building2, permission: "businesses.view" },
  { href: "/admin/billing", label: "Billing & Plans", icon: CreditCard, permission: "billing.view" },
  { href: "/admin/research", label: "Research & Knowledge", icon: FlaskConical, permission: "research.view" },
  { href: "/admin/ai", label: "AI Models & Prompts", icon: Sparkles, permission: "ai.view" },
  { href: "/admin/reference", label: "Reference Data", icon: Database, permission: "reference.view" },
  { href: "/admin/notifications", label: "Notifications", icon: Bell, permission: "notifications.send" },
  { href: "/admin/audit", label: "Audit Log", icon: ScrollText, permission: "audit.view" },
];

export function AdminShell({ user, profile, children, badges = {} }: {
  user: User;
  profile: Profile;
  children: React.ReactNode;
  /** Items waiting for review, by menu link */
  badges?: Record<string, number>;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const items = NAV.filter((n) => can(profile.role, n.permission));

  return (
    <div className="flex h-screen h-dvh overflow-hidden bg-background">
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 flex flex-col w-64 bg-sidebar border-r border-sidebar-border transition-transform duration-300",
          "lg:static lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="flex items-center justify-between p-4 border-b border-sidebar-border">
          <Link href="/admin" className="flex items-center gap-2 font-bold text-lg text-sidebar-foreground">
            <LogoMark size={32} />
            <span>BizMind <span className="text-xs font-semibold uppercase tracking-wider opacity-60">Admin</span></span>
          </Link>
          <button onClick={() => setOpen(false)} className="lg:hidden h-10 w-10 -mr-2 flex items-center justify-center rounded-md hover:bg-sidebar-accent text-sidebar-foreground" aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-0.5">
          {items.map((item) => {
            const active = item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={cn(
                  "flex items-center gap-3 px-3 py-2.5 lg:py-2 rounded-md text-sm font-medium transition-colors",
                  active
                    ? "bg-sidebar-primary text-sidebar-primary-foreground"
                    : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                <span className="flex-1">{item.label}</span>
                {!!badges[item.href] && (
                  <span
                    className="rounded-full bg-amber-500 px-1.5 text-[11px] font-semibold leading-5 text-white tabular-nums"
                    title={`${badges[item.href]} waiting for review`}
                  >
                    {badges[item.href]}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-sidebar-border space-y-2">
          <p className="px-3 text-xs text-sidebar-foreground/60">
            Signed in as <span className="font-medium text-sidebar-foreground">{roleLabel(profile.role)}</span>
          </p>
          <Link
            href="/dashboard"
            className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-sidebar-foreground hover:bg-sidebar-accent"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to app
          </Link>
        </div>
      </aside>

      {open && <div className="fixed inset-0 z-20 bg-black/50 lg:hidden" onClick={() => setOpen(false)} />}

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <DashboardHeader user={user} profile={profile} onMenuClick={() => setOpen(true)} homeHref="/admin" />
        <main className="flex-1 overflow-y-auto p-4 lg:px-8 lg:py-6">{children}</main>
      </div>
    </div>
  );
}
