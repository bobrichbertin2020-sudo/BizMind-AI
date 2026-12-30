"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { IdeaStatus, Json } from "@/types/database";

export type IdeaActionResult = { ok: true; id?: string } | { ok: false; error: string; code?: "plan_limit" };

const money = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? null : Number(String(v).replace(/[^\d.]/g, ""))),
  z.number().nonnegative("Amounts can't be negative").max(1e13).nullable()
);

const ideaSchema = z.object({
  title: z.string().trim().min(2, "Give your idea a name").max(120),
  summary: z.string().trim().max(2000).nullable(),
  industry_name: z.string().trim().max(80).nullable(),
  location: z.string().trim().max(120).nullable(),
  startup_cost_rwf: money,
  monthly_revenue_rwf: money,
  target_customers: z.string().trim().max(1000).nullable(),
  revenue_model: z.string().trim().max(1000).nullable(),
  next_steps: z.array(z.string().trim().min(1).max(300)).max(20),
  risks: z.array(z.string().trim().min(1).max(300)).max(20),
  conversation_id: z.string().uuid().nullable(),
});

export type IdeaInput = z.input<typeof ideaSchema>;

async function authed() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

export async function saveIdea(input: IdeaInput): Promise<IdeaActionResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };

  const parsed = ideaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form" };
  const v = parsed.data;

  // Match a known industry so a business created later gets the right category
  let industryId: string | null = null;
  if (v.industry_name) {
    const { data } = await supabase.from("industries").select("id")
      .ilike("name", `%${v.industry_name.split(/[&,/]/)[0].trim()}%`).limit(1).maybeSingle();
    industryId = data?.id ?? null;
  }

  const { data, error } = await supabase.from("business_ideas").insert({
    user_id: user.id,
    conversation_id: v.conversation_id,
    title: v.title,
    summary: v.summary,
    industry_name: v.industry_name,
    industry_id: industryId,
    location: v.location,
    startup_cost_rwf: v.startup_cost_rwf,
    monthly_revenue_rwf: v.monthly_revenue_rwf,
    target_customers: v.target_customers,
    revenue_model: v.revenue_model,
    next_steps: v.next_steps as Json,
    risks: v.risks as Json,
  }).select("id").single();
  if (error) {
    return error.hint?.startsWith("plan_limit:")
      ? { ok: false, error: error.message, code: "plan_limit" }
      : { ok: false, error: error.message };
  }

  if (v.conversation_id) {
    await supabase.from("ai_conversations").update({ idea_id: data.id }).eq("id", v.conversation_id);
  }

  revalidatePath("/dashboard/ideas");
  return { ok: true, id: data.id };
}

export async function setIdeaStatus(ideaId: string, status: IdeaStatus): Promise<IdeaActionResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!z.string().uuid().safeParse(ideaId).success) return { ok: false, error: "Invalid idea" };
  if (!["IDEA", "PLANNING", "ARCHIVED"].includes(status)) return { ok: false, error: "Invalid status" };

  const { error } = await supabase.from("business_ideas").update({ status }).eq("id", ideaId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/dashboard/ideas");
  revalidatePath(`/dashboard/ideas/${ideaId}`);
  return { ok: true };
}

export async function deleteIdea(ideaId: string): Promise<IdeaActionResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!z.string().uuid().safeParse(ideaId).success) return { ok: false, error: "Invalid idea" };

  const { error } = await supabase.from("business_ideas").delete().eq("id", ideaId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/dashboard/ideas");
  return { ok: true };
}

/** "I've started this business" — creates the business from the idea and opens it. */
export async function startBusinessFromIdea(ideaId: string): Promise<IdeaActionResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!z.string().uuid().safeParse(ideaId).success) return { ok: false, error: "Invalid idea" };

  const { data: idea } = await supabase.from("business_ideas").select("*").eq("id", ideaId).maybeSingle();
  if (!idea) return { ok: false, error: "Idea not found" };
  if (idea.business_id) redirect(`/dashboard/business/${idea.business_id}`);

  let cityId: string | null = null;
  if (idea.location) {
    const { data: city } = await supabase.from("cities").select("id")
      .ilike("name", `%${idea.location.split(",")[0].trim()}%`).limit(1).maybeSingle();
    cityId = city?.id ?? null;
  }

  const { data: biz, error } = await supabase.from("businesses").insert({
    owner_id: user.id,
    name: idea.title,
    description: idea.summary,
    industry_id: idea.industry_id,
    city_id: cityId,
    address: idea.location,
    country_code: "RW",
    status: "ACTIVE",
    founded_date: new Date().toISOString().slice(0, 10),
  }).select("id").single();
  if (error || !biz) return { ok: false, error: error?.message ?? "Couldn't create the business" };

  await supabase.from("business_ideas").update({
    business_id: biz.id, status: "STARTED", started_at: new Date().toISOString(),
  }).eq("id", ideaId);

  // The idea's plan goes with it (as the business's first plan). Not fatal if it has none yet.
  await supabase.rpc("copy_idea_plan_to_business", { p_idea: ideaId });
  await supabase.rpc("copy_idea_inventory_to_business", { p_idea: ideaId });

  revalidatePath("/dashboard/ideas");
  revalidatePath("/dashboard/business");
  revalidatePath("/dashboard/plans");
  revalidatePath("/dashboard/inventory");
  redirect(`/dashboard/business/${biz.id}?from=idea`);
}

// ------------------------------------------------------------------
// Idea workspace sections
// ------------------------------------------------------------------
/** Restores an old section version by copying it into a new version (history is never rewritten). */
export async function restoreSectionVersion(ideaId: string, versionId: string): Promise<IdeaActionResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!z.string().uuid().safeParse(versionId).success || !z.string().uuid().safeParse(ideaId).success) {
    return { ok: false, error: "Invalid version" };
  }
  const { error } = await supabase.rpc("restore_idea_section_version", { p_version_id: versionId });
  if (error) return { ok: false, error: "Couldn't restore that version" };
  revalidatePath(`/dashboard/ideas/${ideaId}`);
  return { ok: true };
}

// ------------------------------------------------------------------
// Conversations
// ------------------------------------------------------------------
export async function renameConversation(id: string, title: string): Promise<IdeaActionResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  const t = title.trim().slice(0, 100);
  if (!t || !z.string().uuid().safeParse(id).success) return { ok: false, error: "Invalid title" };
  const { error } = await supabase.from("ai_conversations").update({ title: t }).eq("id", id);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function deleteConversation(id: string): Promise<IdeaActionResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Invalid chat" };
  const { error } = await supabase.from("ai_conversations").delete().eq("id", id);
  return error ? { ok: false, error: error.message } : { ok: true };
}
