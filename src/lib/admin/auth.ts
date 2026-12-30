// Server-side only: imported by admin layouts, pages and server actions.
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import type { Json, Profile } from "@/types/database";
import { can, isStaffRole, type Permission } from "./permissions";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export interface StaffContext {
  supabase: ServerClient;
  user: User;
  profile: Profile;
}

async function loadStaff(): Promise<StaffContext | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  const profile = data as Profile | null;
  if (!profile || profile.is_suspended || !isStaffRole(profile.role)) return null;

  return { supabase, user, profile };
}

/** For pages and layouts: redirects anyone without the permission. */
export async function requireStaffPage(permission: Permission = "overview.view"): Promise<StaffContext> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login?redirectedFrom=/admin");

  const ctx = await loadStaff();
  if (!ctx) redirect("/dashboard");
  if (!can(ctx.profile.role, permission)) redirect("/admin?denied=1");
  return ctx;
}

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

/** For server actions: returns the context or an error result, never redirects. */
export async function requireStaffAction(
  permission: Permission
): Promise<{ ctx: StaffContext; error?: undefined } | { ctx?: undefined; error: ActionResult }> {
  const ctx = await loadStaff();
  if (!ctx) return { error: { ok: false, error: "Not signed in as staff" } };
  if (!can(ctx.profile.role, permission)) {
    return { error: { ok: false, error: "You don't have permission for this action" } };
  }
  return { ctx };
}

/** For API routes (downloads): the context, or null when not allowed. */
export async function requireStaffRoute(permission: Permission): Promise<StaffContext | null> {
  const ctx = await loadStaff();
  return ctx && can(ctx.profile.role, permission) ? ctx : null;
}

export async function logAdminAction(
  ctx: StaffContext,
  actionType: string,
  targetType: string,
  targetId: string | null,
  details: Record<string, Json | undefined> = {}
) {
  await ctx.supabase.from("admin_actions").insert({
    admin_id: ctx.user.id,
    action_type: actionType,
    target_type: targetType,
    target_id: targetId,
    details: details as Json,
  });
}
