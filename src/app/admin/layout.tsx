import { requireStaffPage } from "@/lib/admin/auth";
import { AdminShell } from "@/components/admin/admin-shell";

export const metadata = { title: { default: "Admin", template: "%s · BizMind Admin" } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, profile } = await requireStaffPage("overview.view");
  return <AdminShell user={user} profile={profile}>{children}</AdminShell>;
}
