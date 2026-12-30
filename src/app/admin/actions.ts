"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaffAction, logAdminAction, type ActionResult } from "@/lib/admin/auth";
import { ALL_ROLES } from "@/lib/admin/permissions";
import type {
  BusinessStatus, Json, PaymentStatus, ResearchJobStatus, SourceStatus,
  SubscriptionStatus, UserRole,
} from "@/types/database";
import { slugify } from "@/lib/utils";

// ------------------------------------------------------------------
// helpers
// ------------------------------------------------------------------
const uuid = z.string().uuid();

function fail(error: unknown): ActionResult {
  if (error instanceof z.ZodError) {
    return { ok: false, error: error.issues.map((i) => i.message).join(", ") };
  }
  if (error && typeof error === "object" && "message" in error) {
    return { ok: false, error: String((error as { message: unknown }).message) };
  }
  return { ok: false, error: "Something went wrong" };
}

function str(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

function optStr(fd: FormData, key: string): string | null {
  const v = str(fd, key);
  return v === "" ? null : v;
}

function parseJson(text: string, field: string): Json {
  if (!text) return {};
  try {
    return JSON.parse(text) as Json;
  } catch {
    throw new z.ZodError([{ code: "custom", path: [field], message: `${field} must be valid JSON` }]);
  }
}

function lines(text: string): string[] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

// ------------------------------------------------------------------
// USERS
// ------------------------------------------------------------------
export async function updateUserRole(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("users.manage");
  if (error) return error;
  try {
    const userId = uuid.parse(str(fd, "user_id"));
    const role = z.enum(ALL_ROLES as [UserRole, ...UserRole[]]).parse(str(fd, "role"));
    if (userId === ctx.user.id) return { ok: false, error: "You can't change your own role" };

    const { error: dbError } = await ctx.supabase.from("profiles").update({ role }).eq("id", userId);
    if (dbError) return fail(dbError);

    await logAdminAction(ctx, "user.role.update", "profile", userId, { role });
    revalidatePath("/admin/users");
    return { ok: true, message: "Role updated" };
  } catch (e) {
    return fail(e);
  }
}

export async function setUserSuspended(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("users.manage");
  if (error) return error;
  try {
    const userId = uuid.parse(str(fd, "user_id"));
    const suspend = str(fd, "suspend") === "true";
    const reason = optStr(fd, "reason");
    if (userId === ctx.user.id) return { ok: false, error: "You can't suspend yourself" };

    const { error: dbError } = await ctx.supabase.from("profiles").update({
      is_suspended: suspend,
      suspended_at: suspend ? new Date().toISOString() : null,
      suspended_reason: suspend ? reason : null,
    }).eq("id", userId);
    if (dbError) return fail(dbError);

    await logAdminAction(ctx, suspend ? "user.suspend" : "user.unsuspend", "profile", userId, { reason });
    revalidatePath("/admin/users");
    return { ok: true, message: suspend ? "User suspended" : "User reactivated" };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------
// BUSINESSES
// ------------------------------------------------------------------
const BUSINESS_STATUSES = ["ACTIVE", "INACTIVE", "PENDING", "SUSPENDED"] as const satisfies readonly BusinessStatus[];

export async function setBusinessStatus(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("businesses.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "business_id"));
    const status = z.enum(BUSINESS_STATUSES).parse(str(fd, "status"));

    const { error: dbError } = await ctx.supabase.from("businesses").update({ status }).eq("id", id);
    if (dbError) return fail(dbError);

    await logAdminAction(ctx, "business.status.update", "business", id, { status });
    revalidatePath("/admin/businesses");
    return { ok: true, message: `Business marked ${status.toLowerCase()}` };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------
// BILLING
// ------------------------------------------------------------------
const SUB_STATUSES = ["ACTIVE", "INACTIVE", "PAST_DUE", "CANCELLED", "TRIAL"] as const satisfies readonly SubscriptionStatus[];
const PAYMENT_STATUSES = ["PENDING", "COMPLETED", "FAILED", "REFUNDED", "CANCELLED"] as const satisfies readonly PaymentStatus[];

export async function updateSubscription(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("billing.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "subscription_id"));
    const status = z.enum(SUB_STATUSES).parse(str(fd, "status"));
    const expires = optStr(fd, "expires_at");
    const expiresAt = expires ? new Date(`${expires}T23:59:59Z`).toISOString() : null;

    const { error: dbError } = await ctx.supabase.from("subscriptions").update({
      status,
      expires_at: expiresAt,
      cancelled_at: status === "CANCELLED" ? new Date().toISOString() : null,
    }).eq("id", id);
    if (dbError) return fail(dbError);

    await logAdminAction(ctx, "subscription.update", "subscription", id, { status, expires_at: expiresAt });
    revalidatePath("/admin/billing");
    return { ok: true, message: "Subscription updated" };
  } catch (e) {
    return fail(e);
  }
}

export async function setPaymentStatus(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("billing.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "payment_id"));
    const status = z.enum(PAYMENT_STATUSES).parse(str(fd, "status"));
    const note = optStr(fd, "reason") ?? optStr(fd, "note");
    // Completing a payment must also activate the plan and write the invoice
    if (status === "COMPLETED") return { ok: false, error: "Use \"Mark as paid\" to complete a payment: it also activates the plan" };

    const { error: dbError } = await ctx.supabase.from("payments").update({ status }).eq("id", id);
    if (dbError) return fail(dbError);

    await logAdminAction(ctx, "payment.status.update", "payment", id, { status, note });
    revalidatePath("/admin/billing");
    return { ok: true, message: "Payment updated" };
  } catch (e) {
    return fail(e);
  }
}

const planSchema = z.object({
  name: z.string().min(2, "Plan name is required"),
  slug: z.string().min(2).regex(/^[a-z0-9-]+$/, "Slug may only contain a-z, 0-9 and -"),
  description: z.string().nullable(),
  price_rwf: z.coerce.number().min(0, "Price can't be negative"),
  interval: z.enum(["monthly", "yearly", "one_time"]),
  sort_order: z.coerce.number().int(),
  is_active: z.boolean(),
});

export async function savePlan(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("billing.manage");
  if (error) return error;
  try {
    const id = optStr(fd, "plan_id");
    const parsed = planSchema.parse({
      name: str(fd, "name"),
      slug: str(fd, "slug") || slugify(str(fd, "name")),
      description: optStr(fd, "description"),
      price_rwf: str(fd, "price_rwf") || "0",
      interval: str(fd, "interval") || "monthly",
      sort_order: str(fd, "sort_order") || "999",
      is_active: fd.get("is_active") === "on",
    });
    const features = lines(str(fd, "features")) as Json;
    const limits = parseJson(str(fd, "limits"), "Limits");

    if (id) {
      uuid.parse(id);
      const { slug: _slug, ...rest } = parsed;
      const { error: dbError } = await ctx.supabase.from("subscription_plans")
        .update({ ...rest, features, limits }).eq("id", id);
      if (dbError) return fail(dbError);
      await logAdminAction(ctx, "plan.update", "subscription_plan", id, { ...rest });
    } else {
      const { data, error: dbError } = await ctx.supabase.from("subscription_plans")
        .insert({ ...parsed, features, limits }).select("id").single();
      if (dbError) return fail(dbError);
      await logAdminAction(ctx, "plan.create", "subscription_plan", data?.id ?? null, { ...parsed });
    }
    revalidatePath("/admin/billing");
    return { ok: true, message: id ? "Plan saved" : "Plan created" };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------
// RESEARCH
// ------------------------------------------------------------------
const SOURCE_STATUSES = ["ACTIVE", "INACTIVE", "ERROR", "PENDING_REVIEW"] as const satisfies readonly SourceStatus[];

export async function createSource(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("research.manage");
  if (error) return error;
  try {
    const name = z.string().min(2, "Source name is required").parse(str(fd, "name"));
    const url = z.string().url("Enter a valid URL").parse(str(fd, "url"));
    const reliability = z.coerce.number().min(0).max(1, "Reliability must be between 0 and 1")
      .parse(str(fd, "reliability_score") || "0.5");

    const { data, error: dbError } = await ctx.supabase.from("research_sources").insert({
      name,
      slug: slugify(name),
      url,
      description: optStr(fd, "description"),
      country_code: optStr(fd, "country_code"),
      source_type: str(fd, "source_type") || "web",
      reliability_score: reliability,
      status: "PENDING_REVIEW",
    }).select("id").single();
    if (dbError) return fail(dbError);

    await logAdminAction(ctx, "research.source.create", "research_source", data?.id ?? null, { name, url });
    revalidatePath("/admin/research");
    return { ok: true, message: "Source added for review" };
  } catch (e) {
    return fail(e);
  }
}

export async function updateSource(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("research.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "source_id"));
    const status = z.enum(SOURCE_STATUSES).parse(str(fd, "status"));
    const reliabilityRaw = str(fd, "reliability_score");
    const update: { status: SourceStatus; reliability_score?: number } = { status };
    if (reliabilityRaw) update.reliability_score = z.coerce.number().min(0).max(1).parse(reliabilityRaw);

    const { error: dbError } = await ctx.supabase.from("research_sources").update(update).eq("id", id);
    if (dbError) return fail(dbError);

    await logAdminAction(ctx, "research.source.update", "research_source", id, update);
    revalidatePath("/admin/research");
    return { ok: true, message: "Source updated" };
  } catch (e) {
    return fail(e);
  }
}

export async function queueResearchJob(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("research.manage");
  if (error) return error;
  try {
    const sourceId = uuid.parse(str(fd, "source_id"));
    const jobType = z.enum(["crawl", "reindex", "extract_insights"]).parse(str(fd, "job_type") || "crawl");

    const { data, error: dbError } = await ctx.supabase.from("research_jobs").insert({
      source_id: sourceId,
      job_type: jobType,
      status: "PENDING",
      config: { requested_by: ctx.user.id },
    }).select("id").single();
    if (dbError) return fail(dbError);

    await logAdminAction(ctx, "research.job.queue", "research_job", data?.id ?? null, { source_id: sourceId, job_type: jobType });
    revalidatePath("/admin/research");
    return { ok: true, message: "Job queued — the research worker will pick it up" };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelResearchJob(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("research.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "job_id"));
    const status: ResearchJobStatus = "CANCELLED";
    const { error: dbError } = await ctx.supabase.from("research_jobs")
      .update({ status, completed_at: new Date().toISOString() })
      .eq("id", id).in("status", ["PENDING", "RUNNING"]);
    if (dbError) return fail(dbError);

    await logAdminAction(ctx, "research.job.cancel", "research_job", id);
    revalidatePath("/admin/research");
    return { ok: true, message: "Job cancelled" };
  } catch (e) {
    return fail(e);
  }
}

export async function reviewDocument(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("research.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "document_id"));
    const decision = z.enum(["approve", "quarantine", "reset"]).parse(str(fd, "decision"));
    const update = {
      approve: { is_approved: true, is_quarantined: false },
      quarantine: { is_approved: false, is_quarantined: true },
      reset: { is_approved: false, is_quarantined: false },
    }[decision];

    const { error: dbError } = await ctx.supabase.from("research_documents").update(update).eq("id", id);
    if (dbError) return fail(dbError);

    await logAdminAction(ctx, `research.document.${decision}`, "research_document", id);
    revalidatePath("/admin/research");
    return { ok: true, message: `Document ${decision === "reset" ? "returned to review" : decision + "d"}` };
  } catch (e) {
    return fail(e);
  }
}

export async function expireInsight(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("research.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "insight_id"));
    const { error: dbError } = await ctx.supabase.from("market_insights")
      .update({ valid_until: new Date().toISOString() }).eq("id", id);
    if (dbError) return fail(dbError);

    await logAdminAction(ctx, "research.insight.expire", "market_insight", id);
    revalidatePath("/admin/research");
    return { ok: true, message: "Insight expired" };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------
// AI — every change is a new versioned record (never edited in place).
// API keys live only in server env vars and are never touched here.
// ------------------------------------------------------------------
export async function createModelVersion(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("ai.manage");
  if (error) return error;
  try {
    const versionName = z.string().min(2, "Version name is required").parse(str(fd, "version_name"));
    const modelId = z.string().min(2, "Model ID is required").parse(str(fd, "model_id"));
    const configuration = parseJson(str(fd, "configuration"), "Configuration");
    if (JSON.stringify(configuration).match(/api[_-]?key|secret|sk-/i)) {
      return { ok: false, error: "Configuration must not contain API keys or secrets" };
    }

    const { data, error: dbError } = await ctx.supabase.from("ai_model_versions").insert({
      version_name: versionName,
      provider: z.enum(["openai", "gemini"], { message: "Choose OpenAI or Gemini" }).parse(str(fd, "provider") || "openai"),
      tier: z.enum(["standard", "advanced"], { message: "Choose the standard or advanced slot" }).parse(str(fd, "tier") || "standard"),
      model_id: modelId,
      embedding_model: str(fd, "embedding_model") || "text-embedding-3-small",
      configuration,
      notes: optStr(fd, "notes"),
      is_active: false,
    }).select("id").single();
    if (dbError) return fail(dbError);

    await logAdminAction(ctx, "ai.model.create", "ai_model_version", data?.id ?? null, { version_name: versionName, model_id: modelId });
    revalidatePath("/admin/ai");
    return { ok: true, message: "Model version created (inactive)" };
  } catch (e) {
    return fail(e);
  }
}

export async function activateModelVersion(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("ai.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "version_id"));
    const { error: dbError } = await ctx.supabase.rpc("admin_activate_model_version", {
      p_version_id: id,
      p_notes: optStr(fd, "notes"),
    });
    if (dbError) return fail(dbError);
    revalidatePath("/admin/ai");
    revalidatePath("/admin");
    return { ok: true, message: "Model activated for its slot and release recorded" };
  } catch (e) {
    return fail(e);
  }
}

export async function createPromptVersion(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("ai.manage");
  if (error) return error;
  try {
    const name = z.string().min(2, "Prompt name is required").parse(str(fd, "name"));
    const promptType = z.string().min(2, "Prompt type is required").regex(/^[a-z0-9_]+$/, "Prompt type: lowercase letters, digits and _")
      .parse(str(fd, "prompt_type"));
    const content = z.string().min(10, "Prompt content is too short").parse(str(fd, "content"));
    const variables = str(fd, "variables").split(",").map((v) => v.trim()).filter(Boolean) as Json;
    const modelVersionId = optStr(fd, "model_version_id");
    if (modelVersionId) uuid.parse(modelVersionId);

    const { data, error: dbError } = await ctx.supabase.from("ai_prompt_versions").insert({
      name, prompt_type: promptType, content, variables, model_version_id: modelVersionId, is_active: false,
    }).select("id").single();
    if (dbError) return fail(dbError);

    await logAdminAction(ctx, "ai.prompt.create", "ai_prompt_version", data?.id ?? null, { name, prompt_type: promptType });
    revalidatePath("/admin/ai");
    return { ok: true, message: "Prompt version created (inactive)" };
  } catch (e) {
    return fail(e);
  }
}

export async function activatePromptVersion(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("ai.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "version_id"));
    const { error: dbError } = await ctx.supabase.rpc("admin_activate_prompt_version", { p_version_id: id });
    if (dbError) return fail(dbError);
    revalidatePath("/admin/ai");
    return { ok: true, message: "Prompt activated" };
  } catch (e) {
    return fail(e);
  }
}

export async function reviewProposal(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("ai.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "proposal_id"));
    const decision = z.enum(["APPROVED", "REJECTED"]).parse(str(fd, "decision"));
    const reason = optStr(fd, "reason");
    // Approving applies the change (activates the proposed version) and records a release, atomically
    const { error: dbError } = await ctx.supabase.rpc("admin_review_proposal", {
      p_proposal_id: id, p_decision: decision, p_reason: reason,
    });
    if (dbError) return fail(dbError);
    revalidatePath("/admin/ai");
    revalidatePath("/admin", "layout");
    return { ok: true, message: decision === "APPROVED" ? "Approved — the new version is now live" : "Proposal rejected" };
  } catch (e) {
    return fail(e);
  }
}

export async function rollbackRelease(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("ai.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "release_id"));
    const { error: dbError } = await ctx.supabase.rpc("admin_rollback_release", { p_release_id: id });
    if (dbError) return fail(dbError);
    revalidatePath("/admin/ai");
    return { ok: true, message: "Rolled back — the previous version is live again" };
  } catch (e) {
    return fail(e);
  }
}

/** Admin → AI → "Run review now": same as the weekly job, but needs only 1 bad rating. */
export async function runAiReviewNow(): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("ai.manage");
  if (error) return error;
  try {
    const { createServiceClient } = await import("@/lib/supabase/service");
    const { runAiReview } = await import("@/lib/ai/learning");
    const r = await runAiReview(createServiceClient(), { force: true, origin: "manual" });
    await logAdminAction(ctx, "ai.review.run", "ai_update_proposal", r.status === "created" ? r.proposalId : null, r);
    revalidatePath("/admin/ai");
    revalidatePath("/admin", "layout");
    return r.status === "created"
      ? { ok: true, message: `Proposal created: current ${r.currentScore}/10 → proposed ${r.proposedScore}/10` }
      : { ok: false, error: r.reason };
  } catch (e) {
    return fail(e);
  }
}

/** Admin → Research → "Run queued jobs now" (the daily job does the same). */
export async function runResearchJobsNow(): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("research.manage");
  if (error) return error;
  try {
    const { createServiceClient } = await import("@/lib/supabase/service");
    const { processResearchJobs } = await import("@/lib/research/worker");
    const jobs = await processResearchJobs(createServiceClient(), 3);
    await logAdminAction(ctx, "research.jobs.run", "research_job", null, { processed: jobs.length });
    revalidatePath("/admin/research");
    if (!jobs.length) return { ok: false, error: "No queued jobs" };
    const failed = jobs.filter((j) => j.status === "FAILED");
    return failed.length
      ? { ok: false, error: `${jobs.length - failed.length} done, ${failed.length} failed: ${String(failed[0].summary.error)}` }
      : { ok: true, message: `${jobs.length} job${jobs.length > 1 ? "s" : ""} done` };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------
// REFERENCE DATA
// ------------------------------------------------------------------
export async function setCountryActive(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("reference.manage");
  if (error) return error;
  try {
    const code = z.string().min(2).max(3).parse(str(fd, "code"));
    const active = str(fd, "active") === "true";
    const { error: dbError } = await ctx.supabase.from("countries").update({ is_active: active }).eq("code", code);
    if (dbError) return fail(dbError);
    await logAdminAction(ctx, active ? "country.enable" : "country.disable", "country", code);
    revalidatePath("/admin/reference");
    return { ok: true, message: `${code} ${active ? "enabled" : "disabled"}` };
  } catch (e) {
    return fail(e);
  }
}

export async function createCity(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("reference.manage");
  if (error) return error;
  try {
    const name = z.string().min(2, "City name is required").parse(str(fd, "name"));
    const countryCode = z.string().min(2).max(3).parse(str(fd, "country_code") || "RW");
    const { data, error: dbError } = await ctx.supabase.from("cities").insert({
      name, country_code: countryCode, district: optStr(fd, "district"),
    }).select("id").single();
    if (dbError) return fail(dbError);
    await logAdminAction(ctx, "city.create", "city", data?.id ?? null, { name, country_code: countryCode });
    revalidatePath("/admin/reference");
    return { ok: true, message: "City added" };
  } catch (e) {
    return fail(e);
  }
}

export async function setCityActive(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("reference.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "city_id"));
    const active = str(fd, "active") === "true";
    const { error: dbError } = await ctx.supabase.from("cities").update({ is_active: active }).eq("id", id);
    if (dbError) return fail(dbError);
    await logAdminAction(ctx, active ? "city.enable" : "city.disable", "city", id);
    revalidatePath("/admin/reference");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function createIndustry(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("reference.manage");
  if (error) return error;
  try {
    const name = z.string().min(2, "Industry name is required").parse(str(fd, "name"));
    const parentId = optStr(fd, "parent_id");
    if (parentId) uuid.parse(parentId);
    const { data, error: dbError } = await ctx.supabase.from("industries").insert({
      name,
      slug: slugify(name),
      description: optStr(fd, "description"),
      icon: optStr(fd, "icon"),
      parent_id: parentId,
      country_code: optStr(fd, "country_code"),
    }).select("id").single();
    if (dbError) return fail(dbError);
    await logAdminAction(ctx, "industry.create", "industry", data?.id ?? null, { name });
    revalidatePath("/admin/reference");
    return { ok: true, message: "Industry added" };
  } catch (e) {
    return fail(e);
  }
}

export async function setIndustryActive(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("reference.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "industry_id"));
    const active = str(fd, "active") === "true";
    const { error: dbError } = await ctx.supabase.from("industries").update({ is_active: active }).eq("id", id);
    if (dbError) return fail(dbError);
    await logAdminAction(ctx, active ? "industry.enable" : "industry.disable", "industry", id);
    revalidatePath("/admin/reference");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function saveCountrySetting(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("reference.manage");
  if (error) return error;
  try {
    const countryCode = z.string().min(2).max(3).parse(str(fd, "country_code") || "RW");
    const key = z.string().min(2, "Setting key is required").regex(/^[a-z0-9_.]+$/, "Key: lowercase, digits, _ and .")
      .parse(str(fd, "setting_key"));
    const value = z.string().min(1, "Value is required").parse(str(fd, "setting_value"));
    const { error: dbError } = await ctx.supabase.from("country_settings").upsert(
      { country_code: countryCode, setting_key: key, setting_value: value },
      { onConflict: "country_code,setting_key" }
    );
    if (dbError) return fail(dbError);
    await logAdminAction(ctx, "country_setting.save", "country_setting", `${countryCode}:${key}`, { value });
    revalidatePath("/admin/reference");
    return { ok: true, message: "Setting saved" };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------
// EDIT / DELETE RECORDS (migration 036)
// ------------------------------------------------------------------

/** Deletes a user account and its data. Refused for staff, yourself, and users with payment records. */
export async function deleteUser(userId: string, confirmEmail: string): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("users.manage");
  if (error) return error;
  try {
    const id = uuid.parse(userId);
    const { data: list } = await ctx.supabase.rpc("admin_list_users", { p_search: confirmEmail.trim(), p_role: null, p_limit: 5, p_offset: 0 });
    const match = (list ?? []).find((u: { id: string; email: string | null }) => u.id === id);
    if (!match || match.email?.toLowerCase() !== confirmEmail.trim().toLowerCase()) {
      return { ok: false, error: "The email you typed doesn't match this user" };
    }
    // The database function checks the rules, deletes, and writes the audit entry
    const { data: email, error: dbError } = await ctx.supabase.rpc("admin_delete_user", { p_user: id });
    if (dbError) return fail(dbError);
    revalidatePath("/admin/users");
    revalidatePath("/admin");
    return { ok: true, message: email ? `Account ${email} deleted` : "Account deleted" };
  } catch (e) {
    return fail(e);
  }
}

export async function updateCity(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("reference.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "city_id"));
    const name = z.string().trim().min(2, "City name is required").max(100).parse(str(fd, "name"));
    const district = optStr(fd, "district");
    const { error: dbError } = await ctx.supabase.from("cities").update({ name, district }).eq("id", id);
    if (dbError) return fail(dbError);
    await logAdminAction(ctx, "city.update", "city", id, { name, district });
    revalidatePath("/admin/reference");
    return { ok: true, message: "City updated" };
  } catch (e) {
    return fail(e);
  }
}

export async function updateIndustry(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("reference.manage");
  if (error) return error;
  try {
    const id = uuid.parse(str(fd, "industry_id"));
    const name = z.string().trim().min(2, "Industry name is required").max(100).parse(str(fd, "name"));
    const update = { name, description: optStr(fd, "description"), icon: optStr(fd, "icon") };
    const { error: dbError } = await ctx.supabase.from("industries").update(update).eq("id", id);
    if (dbError) return fail(dbError);
    await logAdminAction(ctx, "industry.update", "industry", id, update);
    revalidatePath("/admin/reference");
    return { ok: true, message: "Industry updated" };
  } catch (e) {
    return fail(e);
  }
}

/** Deletes a research source. Documents already collected from it are kept (unlinked). */
export async function deleteSource(sourceId: string): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("research.manage");
  if (error) return error;
  try {
    const id = uuid.parse(sourceId);
    const { data: src } = await ctx.supabase.from("research_sources").select("name").eq("id", id).maybeSingle();
    if (!src) return { ok: false, error: "Source not found" };
    const { error: dbError } = await ctx.supabase.from("research_sources").delete().eq("id", id);
    if (dbError) return fail(dbError);
    await logAdminAction(ctx, "research.source.delete", "research_source", id, { name: src.name });
    revalidatePath("/admin/research");
    return { ok: true, message: "Source deleted" };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------
// Research → Market facts: add, edit, delete (shown on Explore Markets)
// ------------------------------------------------------------------
const insightSchema = z.object({
  title: z.string().trim().min(3, "Write a short title").max(200),
  content: z.string().trim().min(10, "Write the fact (at least 10 letters)").max(2000),
  insight_type: z.enum(["price", "demand", "regulation", "trend", "other"], { message: "Choose the kind of fact" }),
  confidence: z.coerce.number().min(0).max(100).transform((n) => Math.round(n) / 100),
});

export async function saveInsight(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("research.manage");
  if (error) return error;
  try {
    const idRaw = str(fd, "insight_id");
    const id = idRaw ? uuid.parse(idRaw) : null;
    const v = insightSchema.parse({
      title: str(fd, "title"), content: str(fd, "content"), insight_type: str(fd, "insight_type"), confidence: str(fd, "confidence") || "80",
    });
    const industry_id = str(fd, "industry_id") ? uuid.parse(str(fd, "industry_id")) : null;
    const city_id = str(fd, "city_id") ? uuid.parse(str(fd, "city_id")) : null;
    const source = str(fd, "source_id") ? uuid.parse(str(fd, "source_id")) : null;
    const until = str(fd, "valid_until");
    if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return { ok: false, error: "Choose a date" };
    const valid_until = until ? new Date(`${until}T23:59:59Z`).toISOString() : null;
    if (!id && !source) return { ok: false, error: "Choose the source of this fact" };

    const row = { ...v, industry_id, city_id, valid_until, ...(source ? { source_ids: [source] } : {}) };
    const { data, error: dbError } = id
      ? await ctx.supabase.from("market_insights").update(row).eq("id", id).select("id").maybeSingle()
      : await ctx.supabase.from("market_insights").insert({ ...row, country_code: "RW", source_ids: [source!], origin: "staff", created_by: ctx.user.id }).select("id").single();
    if (dbError) return fail(dbError);
    if (!data) return { ok: false, error: "Fact not found" };
    await logAdminAction(ctx, id ? "research.insight.update" : "research.insight.create", "market_insight", data.id, { title: v.title });
    revalidatePath("/admin/research");
    revalidatePath("/dashboard/market");
    return { ok: true, message: id ? "Fact updated" : "Fact added" };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteInsight(insightId: string): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("research.manage");
  if (error) return error;
  try {
    const id = uuid.parse(insightId);
    const { data: row } = await ctx.supabase.from("market_insights").select("title").eq("id", id).maybeSingle();
    if (!row) return { ok: false, error: "Fact not found" };
    const { error: dbError } = await ctx.supabase.from("market_insights").delete().eq("id", id);
    if (dbError) return fail(dbError);
    await logAdminAction(ctx, "research.insight.delete", "market_insight", id, { title: row.title });
    revalidatePath("/admin/research");
    revalidatePath("/dashboard/market");
    return { ok: true, message: "Fact deleted" };
  } catch (e) {
    return fail(e);
  }
}
