"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

/**
 * Records under a business: transactions and employees (add, edit, delete),
 * plus archiving and deleting the business. Row-level security decides who may
 * change what (migration 036); these functions only check the input.
 */

export type RecordResult = { ok: true; message?: string } | { ok: false; error: string };

const uuid = z.string().uuid();
const optText = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
const money = z.string().trim().transform((v) => v.replace(/[\s,]/g, ""))
  .pipe(z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, "Enter an amount like 15000 or 15000.50"))
  .transform(Number); // at most 2 decimals, saved as NUMERIC(15,2)
const optMoney = z.string().trim().transform((v) => v.replace(/[\s,]/g, ""))
  .pipe(z.string().regex(/^(\d{1,13}(\.\d{1,2})?)?$/, "Enter an amount like 150000"))
  .transform((v) => (v ? Number(v) : null));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
const optDate = z.string().optional().transform((v) => v || null)
  .pipe(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date").nullable());

async function authed() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form";
const refresh = (businessId: string) => {
  revalidatePath(`/dashboard/business/${businessId}`);
  revalidatePath("/dashboard/business");
};

// ---------- Transactions ----------
const transactionSchema = z.object({
  id: uuid.optional().or(z.literal("")).transform((v) => v || null),
  business_id: uuid,
  type: z.enum(["INCOME", "EXPENSE"], { message: "Choose money in or money out" }),
  amount: money,
  transaction_date: date,
  description: optText(300),
  reference: optText(100),
  category_id: uuid.optional().or(z.literal("")).transform((v) => v || null),
});

export async function saveTransaction(fd: FormData): Promise<RecordResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  const parsed = transactionSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { id, business_id, ...v } = parsed.data;
  if (v.amount <= 0) return { ok: false, error: "The amount must be more than 0" };

  const { error } = id
    ? await supabase.from("transactions").update({ ...v, updated_at: new Date().toISOString() }).eq("id", id).eq("business_id", business_id)
    : await supabase.from("transactions").insert({ ...v, business_id, currency: "RWF", created_by: user.id });
  if (error) return { ok: false, error: /type from this business/i.test(error.message) ? "Choose a type from the list" : error.message };
  refresh(business_id);
  revalidatePath("/dashboard/finance");
  return { ok: true, message: id ? "Transaction updated" : "Transaction added" };
}

export async function deleteTransaction(id: string, businessId: string): Promise<RecordResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!uuid.safeParse(id).success || !uuid.safeParse(businessId).success) return { ok: false, error: "Invalid record" };
  const { error, count } = await supabase.from("transactions").delete({ count: "exact" }).eq("id", id).eq("business_id", businessId);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "Transaction not found" };
  refresh(businessId);
  revalidatePath("/dashboard/finance");
  return { ok: true, message: "Transaction deleted" };
}

// ---------- Employees ----------
const employeeSchema = z.object({
  id: uuid.optional().or(z.literal("")).transform((v) => v || null),
  business_id: uuid,
  full_name: z.string().trim().min(2, "Enter the employee's name").max(150),
  position: optText(100),
  phone: optText(30),
  email: z.string().trim().max(200).optional().transform((v) => v || null)
    .pipe(z.string().email("Enter a valid email, or leave it empty").nullable()),
  salary: optMoney,
  hire_date: optDate,
  is_active: z.enum(["true", "false"]).optional().transform((v) => v !== "false"),
});

export async function saveEmployee(fd: FormData): Promise<RecordResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  const parsed = employeeSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { id, business_id, ...v } = parsed.data;
  const row = { ...v, end_date: v.is_active ? null : new Date().toISOString().slice(0, 10) };

  const { error } = id
    ? await supabase.from("employees").update({ ...row, updated_at: new Date().toISOString() }).eq("id", id).eq("business_id", business_id)
    : await supabase.from("employees").insert({ ...row, business_id, salary_currency: "RWF" });
  if (error) return { ok: false, error: error.message };
  refresh(business_id);
  return { ok: true, message: id ? "Employee updated" : "Employee added" };
}

export async function deleteEmployee(id: string, businessId: string): Promise<RecordResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!uuid.safeParse(id).success || !uuid.safeParse(businessId).success) return { ok: false, error: "Invalid record" };
  const { error, count } = await supabase.from("employees").delete({ count: "exact" }).eq("id", id).eq("business_id", businessId);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "Employee not found" };
  refresh(businessId);
  return { ok: true, message: "Employee removed" };
}

// ---------- The business itself ----------
export async function setBusinessArchived(id: string, archived: boolean): Promise<RecordResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid business" };
  const { error, count } = await supabase.from("businesses")
    .update({ status: archived ? "INACTIVE" : "ACTIVE" }, { count: "exact" }).eq("id", id).eq("owner_id", user.id);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "Only the owner can do this" };
  refresh(id);
  return { ok: true, message: archived ? "Business archived" : "Business restored" };
}

export async function deleteBusiness(id: string): Promise<RecordResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid business" };
  const { error, count } = await supabase.from("businesses").delete({ count: "exact" }).eq("id", id).eq("owner_id", user.id);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "Only the owner can delete this business" };
  revalidatePath("/dashboard/business");
  revalidatePath("/dashboard/ideas");
  return { ok: true, message: "Business deleted" };
}
