import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { buildXlsx, fileResponse, today } from "@/lib/export/xlsx";
import { IDEA_STATUS_LABEL } from "@/lib/ideas";
import type { BusinessIdea } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The user's saved ideas as an Excel list. */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });

  const { data } = await supabase.from("business_ideas").select("*").eq("user_id", user.id).order("updated_at", { ascending: false });
  const ideas = (data ?? []) as BusinessIdea[];

  const file = await buildXlsx([{
    name: "Ideas",
    columns: [
      { header: "Title", width: 32 }, { header: "Status", width: 12 }, { header: "Industry", width: 18 }, { header: "Location", width: 16 },
      { header: "Startup cost (RWF)", kind: "money", width: 18 }, { header: "Monthly revenue (RWF)", kind: "money", width: 20 },
      { header: "Summary", width: 60 }, { header: "Target customers", width: 30 }, { header: "Saved on", kind: "date", width: 12 },
    ],
    rows: ideas.map((i) => [
      i.title, IDEA_STATUS_LABEL[i.status]?.label ?? i.status, i.industry_name, i.location,
      i.startup_cost_rwf, i.monthly_revenue_rwf, i.summary, i.target_customers, i.created_at,
    ]),
  }]);
  return fileResponse(file, `bizmind-ideas-${today()}`, "xlsx");
}
