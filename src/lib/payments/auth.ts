// Server-only: who is paying, for the payment API routes.
import { createClient } from "@/lib/supabase/server";
import { isStaffRole } from "@/lib/admin/permissions";

export async function payingUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase.from("profiles").select("role, is_suspended").eq("id", user.id).single();
  if (!profile || profile.is_suspended) return null;
  return { supabase, user, isStaff: isStaffRole(profile.role) };
}
