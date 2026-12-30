"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

/**
 * Inventory: items, stock in / out / count, suppliers. Row-level security and the
 * database functions of migration 040 decide who may change what; these only check input.
 * Stock amounts change only through record_stock_movement, so every change is in the history.
 */

export type RecordResult = { ok: true; message?: string } | { ok: false; error: string };

const uuid = z.string().uuid();
const optId = uuid.optional().or(z.literal("")).transform((v) => v || null);
const optText = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
const num = (label: string, decimals: number, required = false) => z.string().optional()
  .transform((v) => (v ?? "").trim().replace(/[\s,]/g, ""))
  .pipe(z.string().regex(new RegExp(`^${required ? "" : "("}\\d{1,11}(\\.\\d{1,${decimals}})?${required ? "" : ")?"}$`), label))
  .transform((v) => (v ? Number(v) : null));

async function authed() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form";
const refresh = (businessId: string) => {
  revalidatePath("/dashboard/inventory");
  revalidatePath(`/dashboard/business/${businessId}`);
};
function dbError(message: string): string {
  if (/supplier from this business/i.test(message)) return "Choose a supplier from the list";
  if (/permission denied|row-level security/i.test(message)) return "You can't change this business";
  if (/inventory_items_values_check/i.test(message)) return "Check the name, unit and numbers";
  return message;
}

// ---------- Items ----------
const itemSchema = z.object({
  id: optId,
  business_id: uuid,
  name: z.string().trim().min(1, "Enter the item name").max(150),
  unit: z.string().trim().min(1, "Enter a unit, like kg, piece or bag").max(40),
  category: optText(100),
  sku: optText(60),
  description: optText(500),
  unit_cost: num("Enter a buying price like 1500", 2),
  selling_price: num("Enter a selling price like 2000", 2),
  reorder_point: num("Enter a number like 10 for the low-stock warning", 3),
  quantity_in_stock: num("Enter how many you have now, like 25", 3),
  supplier_id: optId,
  is_active: z.enum(["true", "false"]).optional().transform((v) => v !== "false"),
});

export async function saveItem(fd: FormData): Promise<RecordResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  const parsed = itemSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { id, business_id, quantity_in_stock, ...v } = parsed.data;
  const values = { ...v, unit_cost: v.unit_cost ?? 0, selling_price: v.selling_price ?? 0, reorder_point: v.reorder_point ?? 0 };

  if (id) {
    // The amount in stock is never changed here: use Stock in / out / Count
    const { data, error } = await supabase.from("inventory_items")
      .update({ ...values, updated_at: new Date().toISOString() }).eq("id", id).eq("business_id", business_id).select("id");
    if (error) return { ok: false, error: dbError(error.message) };
    if (!data?.length) return { ok: false, error: "Item not found" };
  } else {
    const { error } = await supabase.from("inventory_items")
      .insert({ ...values, business_id, quantity_in_stock: quantity_in_stock ?? 0 });
    if (error) return { ok: false, error: dbError(error.message) };
  }
  refresh(business_id);
  return { ok: true, message: id ? "Item updated" : "Item added" };
}

export async function deleteItem(id: string, businessId: string): Promise<RecordResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!uuid.safeParse(id).success || !uuid.safeParse(businessId).success) return { ok: false, error: "Invalid record" };
  const { error, count } = await supabase.from("inventory_items").delete({ count: "exact" }).eq("id", id).eq("business_id", businessId);
  if (error) return { ok: false, error: dbError(error.message) };
  if (!count) return { ok: false, error: "Item not found" };
  refresh(businessId);
  return { ok: true, message: "Item deleted" };
}

// ---------- Stock in / out / count ----------
const movementSchema = z.object({
  item_id: uuid,
  business_id: uuid,
  kind: z.enum(["in", "out", "count"], { message: "Choose what happened" }),
  quantity: num("Enter a quantity like 10 or 2.5", 3, true),
  unit_cost: num("Enter a price like 1500", 2),
  movement_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
  note: optText(300),
  record_money: z.string().optional().transform((v) => v === "on" || v === "true"),
});

export async function recordMovement(fd: FormData): Promise<RecordResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  const parsed = movementSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const m = parsed.data;
  if (m.record_money && m.kind !== "count" && !m.unit_cost) {
    return { ok: false, error: m.kind === "in" ? "Enter the buying price to record the money" : "Enter the selling price to record the money" };
  }
  const { data, error } = await supabase.rpc("record_stock_movement", {
    p_item: m.item_id, p_kind: m.kind, p_quantity: m.quantity!, p_unit_cost: m.unit_cost,
    p_note: m.note, p_date: m.movement_date, p_record_money: m.record_money && m.kind !== "count",
  });
  if (error) return { ok: false, error: dbError(error.message) };
  refresh(m.business_id);
  if (data?.transaction_id) revalidatePath("/dashboard/finance");
  const label = m.kind === "in" ? "Stock added" : m.kind === "out" ? "Stock taken out" : "Stock count saved";
  return { ok: true, message: data?.transaction_id ? `${label}, money recorded` : label };
}

// ---------- Suppliers ----------
const supplierSchema = z.object({
  id: optId,
  business_id: uuid,
  name: z.string().trim().min(1, "Enter the supplier's name").max(150),
  phone: optText(30),
  email: z.string().trim().max(200).optional().transform((v) => v || null)
    .pipe(z.string().email("Enter a valid email, or leave it empty").nullable()),
  address: optText(300),
  notes: optText(500),
});

export async function saveSupplier(fd: FormData): Promise<RecordResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  const parsed = supplierSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { id, business_id, ...v } = parsed.data;
  if (id) {
    const { data, error } = await supabase.from("suppliers")
      .update({ ...v, updated_at: new Date().toISOString() }).eq("id", id).eq("business_id", business_id).select("id");
    if (error) return { ok: false, error: dbError(error.message) };
    if (!data?.length) return { ok: false, error: "Supplier not found" };
  } else {
    const { error } = await supabase.from("suppliers").insert({ ...v, business_id });
    if (error) return { ok: false, error: dbError(error.message) };
  }
  refresh(business_id);
  return { ok: true, message: id ? "Supplier updated" : "Supplier added" };
}

export async function deleteSupplier(id: string, businessId: string): Promise<RecordResult> {
  const { supabase, user } = await authed();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!uuid.safeParse(id).success || !uuid.safeParse(businessId).success) return { ok: false, error: "Invalid record" };
  const { error, count } = await supabase.from("suppliers").delete({ count: "exact" }).eq("id", id).eq("business_id", businessId);
  if (error) return { ok: false, error: dbError(error.message) };
  if (!count) return { ok: false, error: "Supplier not found" };
  refresh(businessId);
  return { ok: true, message: "Supplier deleted" };
}
