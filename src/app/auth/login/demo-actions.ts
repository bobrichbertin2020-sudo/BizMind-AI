"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// One-click demo sign-in. Passwords live only in server env (written by
// scripts/seed-demo.mjs) and never reach the browser. Off unless
// DEMO_LOGIN_ENABLED=true.

export type DemoAccount = "entrepreneur" | "admin";

const DEMO: Record<DemoAccount, { email: string; passwordEnv: string; portal: string }> = {
  entrepreneur: {
    email: "demo.entrepreneur@bizmind.demo",
    passwordEnv: "DEMO_ENTREPRENEUR_PASSWORD",
    portal: "/dashboard/chat",
  },
  admin: {
    email: "demo.admin@bizmind.demo",
    passwordEnv: "DEMO_ADMIN_PASSWORD",
    portal: "/admin",
  },
};

export async function signInAsDemo(account: DemoAccount): Promise<{ error: string } | never> {
  if (process.env.DEMO_LOGIN_ENABLED !== "true") return { error: "Demo login is turned off." };

  const demo = DEMO[account];
  if (!demo) return { error: "Unknown demo account." };

  const password = process.env[demo.passwordEnv];
  if (!password) return { error: "Demo account is not set up. Run: node scripts/seed-demo.mjs" };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: demo.email, password });
  if (error) return { error: "Demo sign-in failed. Re-run: node scripts/seed-demo.mjs" };

  redirect(demo.portal);
}
