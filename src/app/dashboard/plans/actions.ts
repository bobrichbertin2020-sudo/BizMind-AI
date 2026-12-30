"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { parsePlan, planFromForm, planIsEmpty } from "@/lib/plans";
import type { Json } from "@/types/database";

/**
 * Business plans: save an edit (as a new version), create, rename, delete and restore.
 * The database functions of migrations 016 and 038 check who may do what.
 */

export type PlanResult = { ok: true; message?: string; href?: string } | { ok: false; error: string };

const uuid = z.string().uuid();

async function authed() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

const friendly = (msg: string) => (/not found|42501|permission/i.test(msg) ? "Plan not found, or you can't change it" : msg);

function refresh(planId?: string) {
  revalidatePath("/dashboard/plans");
  if (planId) revalidatePath(`/dashboard/plans/${planId}`);
}

/** Saves the editor's form as a new version of an idea's plan or a business plan. */
export async function savePlan(fd: FormData): Promise<PlanResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  const kind = fd.get("kind");
  const id = String(fd.get("id") ?? "");
  if ((kind !== "idea" && kind !== "business") || !uuid.safeParse(id).success) return { ok: false, error: "Invalid plan" };
  const note = String(fd.get("note") ?? "").trim().slice(0, 300) || null;
  const content = planFromForm(fd);
  if (planIsEmpty(content)) return { ok: false, error: "Write something in at least one part of the plan" };

  if (kind === "idea") {
    const { data: section } = await supabase.from("idea_sections").select("id").eq("idea_id", id).eq("section_type", "plan").maybeSingle();
    if (!section) return { ok: false, error: "Idea not found" };
    const { error } = await supabase.rpc("save_idea_section_version", {
      p_section_id: section.id, p_content: content as unknown as Json, p_source: "user", p_instruction: note ?? "Edited by you",
    });
    if (error) return { ok: false, error: friendly(error.message) };
    revalidatePath(`/dashboard/ideas/${id}`);
    refresh();
    return { ok: true, message: "Plan saved as a new version", href: `/dashboard/ideas/${id}?tab=plan` };
  }

  const { error } = await supabase.rpc("save_business_plan_version", {
    p_plan: id, p_content: content as unknown as Json, p_source: "user", p_note: note,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh(id);
  return { ok: true, message: "Plan saved as a new version", href: `/dashboard/plans/${id}` };
}

const createSchema = z.object({
  business_id: uuid,
  title: z.string().trim().min(2, "Give the plan a name").max(150),
  from: z.string().refine((v) => v === "empty" || uuid.safeParse(v).success, "Choose how to start"),
});

/** A new plan for a business: empty, or a copy of one of the user's idea plans. */
export async function createPlan(fd: FormData): Promise<PlanResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  const parsed = createSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form" };
  const { business_id, title, from } = parsed.data;

  let content: Json = {};
  let idea: string | null = null;
  if (from !== "empty") {
    const { data: section } = await supabase.from("idea_sections").select("current_version_id").eq("idea_id", from).eq("section_type", "plan").maybeSingle();
    if (!section?.current_version_id) return { ok: false, error: "That idea has no plan yet" };
    const { data: v } = await supabase.from("idea_section_versions").select("content").eq("id", section.current_version_id).maybeSingle();
    if (!v) return { ok: false, error: "That idea has no plan yet" };
    content = parsePlan(v.content) as unknown as Json;
    idea = from;
  }

  const { data, error } = await supabase.rpc("create_business_plan", {
    p_business: business_id, p_title: title, p_content: content, p_source: idea ? "copy" : "new", p_idea: idea,
  });
  if (error || !data) return { ok: false, error: friendly(error?.message ?? "Couldn't create the plan") };
  refresh();
  return { ok: true, message: "Plan created", href: idea ? `/dashboard/plans/${data}` : `/dashboard/plans/${data}/edit` };
}

export async function renamePlan(fd: FormData): Promise<PlanResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  const id = String(fd.get("id") ?? "");
  const title = String(fd.get("title") ?? "").trim();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid plan" };
  if (title.length < 2 || title.length > 150) return { ok: false, error: "Give the plan a name (2 to 150 letters)" };
  const { error } = await supabase.rpc("rename_business_plan", { p_plan: id, p_title: title });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh(id);
  return { ok: true, message: "Plan renamed" };
}

export async function deletePlan(id: string): Promise<PlanResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid plan" };
  const { error, count } = await supabase.from("business_plans").delete({ count: "exact" }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "Plan not found" };
  refresh();
  return { ok: true, message: "Plan deleted" };
}

/** Restores an old version by saving it again as the newest one (history is never rewritten). */
export async function restorePlanVersion(planId: string, versionId: string): Promise<PlanResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!uuid.safeParse(planId).success || !uuid.safeParse(versionId).success) return { ok: false, error: "Invalid version" };
  const { data: v } = await supabase.from("business_plan_versions").select("content, version_no").eq("id", versionId).eq("plan_id", planId).maybeSingle();
  if (!v) return { ok: false, error: "Version not found" };
  const { error } = await supabase.rpc("save_business_plan_version", {
    p_plan: planId, p_content: v.content, p_source: "restore", p_note: `Restored from version ${v.version_no}`, p_restored_from: versionId,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh(planId);
  return { ok: true, message: `Version ${v.version_no} restored`, href: `/dashboard/plans/${planId}` };
}
