import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { Pdf } from "@/lib/export/pdf";
import { fileResponse, safeFileName } from "@/lib/export/xlsx";
import { parsePlan, writePlanPdf } from "@/lib/plans";
import { formatDate } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidRe = /^[0-9a-f-]{36}$/i;

/** A business plan as a PDF: the current version, or ?v=<version id>. Row-level security decides who may read it. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = new URL(req.url).searchParams.get("v");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
  if (!uuidRe.test(id) || (v && !uuidRe.test(v))) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: plan } = await supabase.from("business_plans")
    .select("id, title, businesses(name, cities(name), industries(name))").eq("id", id).maybeSingle();
  if (!plan) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let q = supabase.from("business_plan_versions").select("version_no, content, created_at").eq("plan_id", id);
  q = v ? q.eq("id", v) : q.order("version_no", { ascending: false }).limit(1);
  const { data: version } = await q.maybeSingle();
  if (!version) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const biz = plan.businesses as unknown as { name: string; cities: { name: string } | null; industries: { name: string } | null } | null;
  const pdf = new Pdf(plan.title, [biz?.name, biz?.industries?.name, biz?.cities?.name || "Rwanda"].filter(Boolean).join(" · "));
  pdf.facts([["Version", `${version.version_no} (${formatDate(version.created_at)})`]]);
  writePlanPdf(pdf, parsePlan(version.content));
  const file = await pdf.finish(`${plan.title} · version ${version.version_no}`);
  return fileResponse(file, `${safeFileName(plan.title, "business-plan")}-v${version.version_no}`, "pdf");
}
