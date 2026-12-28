import { requireStaffPage } from "@/lib/admin/auth";
import { can } from "@/lib/admin/permissions";
import { AdminShell } from "@/components/admin/admin-shell";

export const metadata = { title: { default: "Admin", template: "%s · BizMind Admin" } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, profile, supabase } = await requireStaffPage("overview.view");

  // "Needs your attention" badges in the menu (the AI asks for review here)
  const [proposals, documents] = await Promise.all([
    can(profile.role, "ai.view")
      ? supabase.from("ai_update_proposals").select("id", { count: "exact", head: true }).eq("status", "PENDING")
      : Promise.resolve({ count: 0 }),
    can(profile.role, "research.view")
      ? supabase.from("research_documents").select("id", { count: "exact", head: true })
          .eq("is_approved", false).eq("is_quarantined", false)
      : Promise.resolve({ count: 0 }),
  ]);
  const badges = { "/admin/ai": proposals.count ?? 0, "/admin/research": documents.count ?? 0 };

  return <AdminShell user={user} profile={profile} badges={badges}>{children}</AdminShell>;
}
