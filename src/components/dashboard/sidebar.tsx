"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Brain, LayoutDashboard, Lightbulb, TrendingUp, FileText,
  Calculator, Store, Package, MessageSquare, BarChart3,
  CreditCard, Settings, ChevronRight, X, Shield, LifeBuoy
} from "lucide-react";
import type { Profile } from "@/types/database";
import { isStaffRole } from "@/lib/admin/permissions";
import { cn, getInitials } from "@/lib/utils";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";

interface Props {
  profile: Profile;
  billingOn: boolean;
  isOpen: boolean;
  onClose: () => void;
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ElementType;
  badge?: string;
}

const NAV_ITEMS: { section: string; items: NavItem[] }[] = [
  {
    section: "BizMind AI",
    items: [
      { href: "/dashboard/chat", label: "Chat with BizMind", icon: MessageSquare },
      { href: "/dashboard/ideas", label: "My Ideas", icon: Lightbulb },
    ],
  },
  {
    section: "Main",
    items: [
      { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
      { href: "/dashboard/market", label: "Explore Markets", icon: TrendingUp },
      { href: "/dashboard/plans", label: "Business Plans", icon: FileText },
    ],
  },
  {
    section: "Finance",
    items: [
      { href: "/dashboard/finance", label: "Money & Finance", icon: Calculator },
      { href: "/dashboard/reports", label: "Reports", icon: BarChart3 },
    ],
  },
  {
    section: "Operations",
    items: [
      { href: "/dashboard/business", label: "My Businesses", icon: Store },
      { href: "/dashboard/inventory", label: "Inventory", icon: Package },
    ],
  },
  {
    section: "Account",
    items: [
      { href: "/dashboard/subscription", label: "Subscription", icon: CreditCard },
      { href: "/dashboard/settings", label: "Settings", icon: Settings },
      { href: "/contact", label: "Help & contact", icon: LifeBuoy },
    ],
  },
];

const ADMIN_ITEMS = [
  { href: "/admin", label: "Admin Portal", icon: Shield },
];

export function DashboardSidebar({ profile, billingOn, isOpen, onClose }: Props) {
  const pathname = usePathname();
  // Free mode: no Subscription link
  const navItems = billingOn
    ? NAV_ITEMS
    : NAV_ITEMS.map((s) => ({ ...s, items: s.items.filter((i) => i.href !== "/dashboard/subscription") }));
  const isAdmin = isStaffRole(profile.role);

  return (
    <aside
      className={cn(
        "fixed inset-y-0 left-0 z-30 flex flex-col w-64 bg-sidebar border-r border-sidebar-border transition-transform duration-300",
        "lg:static lg:translate-x-0",
        isOpen ? "translate-x-0" : "-translate-x-full"
      )}
    >
      {/* Logo */}
      <div className="flex items-center justify-between p-4 border-b border-sidebar-border">
        <Link href="/dashboard/chat" className="flex items-center gap-2 font-bold text-lg text-sidebar-foreground">
          <div className="w-8 h-8 bg-brand-600 rounded-lg flex items-center justify-center">
            <Brain className="h-5 w-5 text-white" />
          </div>
          BizMind AI
        </Link>
        <button
          onClick={onClose}
          className="lg:hidden h-10 w-10 -mr-2 flex items-center justify-center rounded-md hover:bg-sidebar-accent text-sidebar-foreground"
          aria-label="Close menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-6 scrollbar-hide">
        {navItems.map((section) => (
          <div key={section.section}>
            <p className="text-xs font-semibold text-sidebar-foreground/50 uppercase tracking-wider px-3 mb-1">
              {section.section}
            </p>
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const isActive = item.href === "/dashboard"
                  ? pathname === "/dashboard"
                  : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onClose}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2.5 lg:py-2 rounded-md text-sm font-medium transition-colors group",
                      isActive
                        ? "bg-sidebar-primary text-sidebar-primary-foreground"
                        : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    )}
                  >
                    <item.icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1">{item.label}</span>
                    {isActive && <ChevronRight className="h-3 w-3 ml-auto opacity-50" />}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}

        {/* Admin section */}
        {isAdmin && (
          <>
            <Separator />
            <div>
              <p className="text-xs font-semibold text-sidebar-foreground/50 uppercase tracking-wider px-3 mb-1">
                Administration
              </p>
              <div className="space-y-0.5">
                {ADMIN_ITEMS.map((item) => {
                  const isActive = pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onClose}
                      className={cn(
                        "flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors",
                        isActive
                          ? "bg-sidebar-primary text-sidebar-primary-foreground"
                          : "text-sidebar-foreground hover:bg-sidebar-accent"
                      )}
                    >
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </nav>

      {/* Profile footer */}
      <div className="p-4 border-t border-sidebar-border">
        <Link href="/dashboard/settings" className="flex items-center gap-3 hover:bg-sidebar-accent rounded-lg p-2 transition-colors">
          <Avatar className="h-8 w-8">
            <AvatarFallback className="bg-brand-100 text-brand-700 text-xs font-semibold">
              {getInitials(profile.full_name || "U")}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-sidebar-foreground truncate">
              {profile.full_name || "User"}
            </p>
            <p className="text-xs text-sidebar-foreground/60 truncate capitalize">
              {profile.role.toLowerCase().replace(/_/g, " ")}
            </p>
          </div>
        </Link>
      </div>
    </aside>
  );
}
