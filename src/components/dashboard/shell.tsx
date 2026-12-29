"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import type { Profile } from "@/types/database";
import { DashboardSidebar } from "./sidebar";
import { DashboardHeader } from "./header";
import { MobileNav } from "./mobile-nav";
import { cn } from "@/lib/utils";

interface Props {
  user: User;
  profile: Profile;
  /** Payments switched on in Admin → Billing (off = free mode, no plan pages) */
  billingOn: boolean;
  children: React.ReactNode;
}

export function DashboardShell({ user, profile, billingOn, children }: Props) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const isChat = usePathname().startsWith("/dashboard/chat");

  return (
    <div className="flex h-screen h-dvh overflow-hidden bg-background">
      {/* Sidebar */}
      <DashboardSidebar
        profile={profile}
        billingOn={billingOn}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <DashboardHeader
          user={user}
          profile={profile}
          onMenuClick={() => setSidebarOpen(true)}
        />
        <main
          className={cn(
            "flex-1 min-h-0",
            isChat ? "overflow-hidden" : "overflow-y-auto p-4 lg:px-8 lg:py-6"
          )}
        >
          {children}
        </main>
        <MobileNav onMenuClick={() => setSidebarOpen(true)} />
      </div>
    </div>
  );
}
