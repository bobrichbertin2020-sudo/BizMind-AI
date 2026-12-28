import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isStaffRole } from "@/lib/admin/permissions";

/**
 * Where "Continue with Google" lands after sign-in: staff go to the admin portal, everyone else to
 * the chat (new users are sent on to onboarding by the dashboard).
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/auth/login", request.url));

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return NextResponse.redirect(new URL(isStaffRole(profile?.role) ? "/admin" : "/dashboard/chat", request.url));
}
