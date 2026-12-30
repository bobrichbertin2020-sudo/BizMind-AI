"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { forecastInputSchema, resultSummary, runAllScenarios, SCENARIO_RULES } from "@/lib/finance/calc";
import type { Json } from "@/types/database";

/**
 * Money & Finance: cost types (add, rename, delete) and saved forecasts (save, rename,
 * delete). Row-level security decides who may change what (migrations 008, 037).
 */

export type FinanceResult = { ok: true; message?: string; id?: string } | { ok: false; error: string };

const uuid = z.string().uuid();
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form";

async function authed() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

function refresh(businessId?: string | null) {
  revalidatePath("/dashboard/finance");
  if (businessId) revalidatePath(`/dashboard/business/${businessId}`);
}

const friendly = (msg: string) =>
  /uq_expense_categories_name|duplicate key/i.test(msg) ? "You already have a type with this name" : msg;

// ---------- Cost types ----------
const categorySchema = z.object({
  id: uuid.optional().or(z.literal("")).transform((v) => v || null),
  business_id: uuid,
  applies_to: z.enum(["INCOME", "EXPENSE"]),
  name: z.string().trim().min(2, "Enter a name (at least 2 letters)").max(60, "Keep the name under 60 letters"),
});

export async function saveCategory(fd: FormData): Promise<FinanceResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  const parsed = categorySchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { id, business_id, applies_to, name } = parsed.data;

  const { error, count } = id
    ? await supabase.from("expense_categories").update({ name }, { count: "exact" }).eq("id", id).eq("business_id", business_id)
    : await supabase.from("expense_categories").insert({ business_id, applies_to, name }, { count: "exact" });
  if (error) return { ok: false, error: friendly(error.message) };
  if (!count) return { ok: false, error: "Type not found" };
  refresh(business_id);
  return { ok: true, message: id ? "Type renamed" : "Type added" };
}

export async function deleteCategory(id: string, businessId: string): Promise<FinanceResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!uuid.safeParse(id).success || !uuid.safeParse(businessId).success) return { ok: false, error: "Invalid type" };
  // Transactions keep their amounts and become "No type chosen" (ON DELETE SET NULL)
  const { error, count } = await supabase.from("expense_categories").delete({ count: "exact" }).eq("id", id).eq("business_id", businessId);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "Type not found" };
  refresh(businessId);
  return { ok: true, message: "Type deleted" };
}

// ---------- Saved forecasts ----------
const forecastSchema = z.object({
  id: uuid.optional().or(z.literal("")).transform((v) => v || null),
  business_id: uuid.optional().or(z.literal("")).transform((v) => v || null),
  idea_id: uuid.optional().or(z.literal("")).transform((v) => v || null),
  title: z.string().trim().min(2, "Give the forecast a name").max(120),
  inputs: z.string().max(4000).transform((s, ctx) => {
    try { return JSON.parse(s) as unknown; } catch { ctx.addIssue({ code: "custom", message: "Check the numbers" }); return z.NEVER; }
  }).pipe(forecastInputSchema),
});

export async function saveForecast(fd: FormData): Promise<FinanceResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  const parsed = forecastSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { id, business_id, idea_id, title, inputs } = parsed.data;
  if (!business_id === !idea_id) return { ok: false, error: "Choose a business or an idea" };

  // Results are worked out here, never taken from the browser
  const all = runAllScenarios(inputs);
  const row = {
    title,
    period_months: inputs.months,
    assumptions: inputs as unknown as Json,
    scenarios: SCENARIO_RULES as unknown as Json,
    results: {
      pessimistic: resultSummary(all.pessimistic),
      realistic: resultSummary(all.realistic),
      optimistic: resultSummary(all.optimistic),
    } as unknown as Json,
  };

  if (id) {
    let q = supabase.from("financial_forecasts").update(row, { count: "exact" }).eq("id", id);
    q = business_id ? q.eq("business_id", business_id) : q.eq("idea_id", idea_id!);
    const { error, count } = await q;
    if (error) return { ok: false, error: error.message };
    if (!count) return { ok: false, error: "Forecast not found" };
    refresh(business_id);
    return { ok: true, message: "Forecast updated", id };
  }
  const { data, error } = await supabase.from("financial_forecasts")
    .insert({ ...row, business_id, idea_id, created_by: user.id }).select("id").single();
  if (error || !data) return { ok: false, error: error?.message ?? "Couldn't save the forecast" };
  refresh(business_id);
  return { ok: true, message: "Forecast saved", id: data.id };
}

export async function deleteForecast(id: string): Promise<FinanceResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid forecast" };
  const { error, count } = await supabase.from("financial_forecasts").delete({ count: "exact" }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "Forecast not found" };
  refresh();
  return { ok: true, message: "Forecast deleted" };
}
