// Business plans: the plan of an idea (its "plan" section) and the plans of a business.
// Both use the same content shape, so they are edited, shown and downloaded the same way.

import type { createClient } from "@/lib/supabase/server";
import { parseStoredContent, type PlanContent } from "@/lib/idea-sections";
import type { Pdf } from "@/lib/export/pdf";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export const PLAN_LIMITS = { text: 4000, listItems: 15, listItem: 500, milestones: 15, when: 100, what: 500 } as const;

export const EMPTY_PLAN: PlanContent = {
  executive_summary: "", problem: "", solution: "", value_proposition: "",
  marketing: [], operations: [], team: "", legal_steps: [], milestones: [],
};

export const parsePlan = (content: unknown): PlanContent => parseStoredContent("plan", content);

/** The plan editor's form → plan content. Lists are one item per line. */
export function planFromForm(fd: FormData): PlanContent {
  const text = (k: string) => String(fd.get(k) ?? "").trim().slice(0, PLAN_LIMITS.text);
  const lines = (k: string) => String(fd.get(k) ?? "").split(/\r?\n/).map((s) => s.replace(/^\s*[-•*\d.)]+\s+/, "").trim())
    .filter(Boolean).slice(0, PLAN_LIMITS.listItems).map((s) => s.slice(0, PLAN_LIMITS.listItem));
  const when = fd.getAll("milestone_when").map((v) => String(v).trim());
  const what = fd.getAll("milestone_what").map((v) => String(v).trim());
  const milestones = what.map((w, i) => ({ when: (when[i] ?? "").slice(0, PLAN_LIMITS.when), what: w.slice(0, PLAN_LIMITS.what) }))
    .filter((m) => m.what || m.when).slice(0, PLAN_LIMITS.milestones);
  return parsePlan({
    executive_summary: text("executive_summary"), problem: text("problem"), solution: text("solution"),
    value_proposition: text("value_proposition"), team: text("team"),
    marketing: lines("marketing"), operations: lines("operations"), legal_steps: lines("legal_steps"), milestones,
  });
}

export const planIsEmpty = (p: PlanContent) =>
  !p.executive_summary && !p.problem && !p.solution && !p.value_proposition && !p.team &&
  !p.marketing.length && !p.operations.length && !p.legal_steps.length && !p.milestones.length;

/** How complete a plan is: the parts that have something written. */
export function planProgress(p: PlanContent) {
  const parts = [p.executive_summary, p.problem, p.solution, p.value_proposition, p.team, p.marketing.length, p.operations.length, p.legal_steps.length, p.milestones.length];
  return { done: parts.filter(Boolean).length, total: parts.length };
}

export type PlanListItem = {
  kind: "idea" | "business";
  id: string;            // idea id or business plan id
  title: string;
  subtitle: string;      // "Idea" / business name
  href: string;
  pdfHref: string;
  editHref: string;
  status: "ready" | "generating" | "pending" | "failed";
  versionNo: number | null;
  updatedAt: string | null;
  summary: string;
  progress: { done: number; total: number };
};

/** Every plan the user can open: their ideas' plans and their businesses' plans. */
export async function loadPlanList(supabase: ServerClient, userId: string) {
  const [{ data: ideas }, { data: plans }, { data: businesses }] = await Promise.all([
    supabase.from("business_ideas").select("id, title, status, business_id").eq("user_id", userId).neq("status", "ARCHIVED")
      .order("updated_at", { ascending: false }),
    supabase.from("business_plans").select("id, business_id, title, content, version, updated_at, idea_id, businesses(name)")
      .order("updated_at", { ascending: false }),
    supabase.from("businesses").select("id, name").eq("owner_id", userId).order("created_at", { ascending: false }),
  ]);

  const ideaIds = (ideas ?? []).map((i) => i.id);
  const { data: sections } = ideaIds.length
    ? await supabase.from("idea_sections").select("idea_id, status, current_version_id").in("idea_id", ideaIds).eq("section_type", "plan")
    : { data: [] };
  const versionIds = (sections ?? []).map((s) => s.current_version_id).filter((x): x is string => !!x);
  const { data: versions } = versionIds.length
    ? await supabase.from("idea_section_versions").select("id, version_no, content, created_at").in("id", versionIds)
    : { data: [] };
  const vById = new Map((versions ?? []).map((v) => [v.id, v]));
  const sByIdea = new Map((sections ?? []).map((s) => [s.idea_id, s]));

  const ideaPlans: PlanListItem[] = (ideas ?? []).map((i) => {
    const s = sByIdea.get(i.id);
    const v = s?.current_version_id ? vById.get(s.current_version_id) : undefined;
    const c = parsePlan(v?.content);
    return {
      kind: "idea", id: i.id, title: i.title, subtitle: i.status === "STARTED" ? "Idea (started as a business)" : "Idea",
      href: `/dashboard/ideas/${i.id}?tab=plan`, pdfHref: `/api/export/ideas/${i.id}/pdf`, editHref: `/dashboard/plans/idea/${i.id}/edit`,
      status: (s?.status ?? "pending") as PlanListItem["status"],
      versionNo: v?.version_no ?? null, updatedAt: v?.created_at ?? null,
      summary: c.executive_summary, progress: planProgress(c),
    };
  });

  type PlanRow = { id: string; business_id: string; title: string; content: unknown; version: number; updated_at: string; idea_id: string | null; businesses: { name: string } | null };
  const businessPlans: PlanListItem[] = ((plans ?? []) as unknown as PlanRow[]).map((p) => {
    const c = parsePlan(p.content);
    return {
      kind: "business", id: p.id, title: p.title, subtitle: p.businesses?.name ?? "Business",
      href: `/dashboard/plans/${p.id}`, pdfHref: `/api/export/plans/${p.id}/pdf`, editHref: `/dashboard/plans/${p.id}/edit`,
      status: "ready", versionNo: p.version || null, updatedAt: p.updated_at,
      summary: c.executive_summary, progress: planProgress(c),
    };
  });

  // Ideas that have a plan, to copy from when making a new business plan
  const copyable = ideaPlans.filter((p) => p.versionNo !== null).map((p) => ({ id: p.id, title: p.title }));
  return { ideaPlans, businessPlans, businesses: (businesses ?? []) as { id: string; name: string }[], copyable };
}

/** Writes a plan into a PDF (used by the idea and business plan downloads). */
export function writePlanPdf(pdf: Pdf, plan: PlanContent, heading = "Business plan") {
  pdf.heading(heading);
  if (planIsEmpty(plan)) { pdf.paragraph("Nothing written yet.", { muted: true }); return; }
  if (plan.executive_summary) { pdf.subheading("Summary"); pdf.paragraph(plan.executive_summary); }
  if (plan.problem) { pdf.subheading("The problem"); pdf.paragraph(plan.problem); }
  if (plan.solution) { pdf.subheading("The solution"); pdf.paragraph(plan.solution); }
  if (plan.value_proposition) { pdf.subheading("Why customers will choose it"); pdf.paragraph(plan.value_proposition); }
  if (plan.marketing.length) { pdf.subheading("Marketing"); pdf.bullets(plan.marketing); }
  if (plan.operations.length) { pdf.subheading("Day-to-day operations"); pdf.bullets(plan.operations); }
  if (plan.team) { pdf.subheading("Team"); pdf.paragraph(plan.team); }
  if (plan.legal_steps.length) { pdf.subheading("Registration & legal steps (Rwanda)"); pdf.bullets(plan.legal_steps); }
  if (plan.milestones.length) {
    pdf.subheading("Milestones");
    pdf.table([{ header: "When", width: 1 }, { header: "What", width: 3 }], plan.milestones.map((m) => [m.when, m.what]));
  }
}
