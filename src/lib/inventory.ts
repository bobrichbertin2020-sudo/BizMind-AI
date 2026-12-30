import type { createClient } from "@/lib/supabase/server";
import type { IdeaInventoryLine, InventoryItem, StockMovement, Supplier } from "@/types/database";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export const MOVEMENT_LABEL: Record<StockMovement["kind"], string> = {
  start: "Starting stock",
  in: "Stock in",
  out: "Stock out",
  count: "Counted",
};

/** 12.5 → "12.5", 3 → "3", 1200 → "1,200" */
export function qty(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  return v.toLocaleString("en-US", { maximumFractionDigits: 3 });
}

export type ItemRow = InventoryItem & { supplier_name: string | null; status: "ok" | "low" | "out" | "inactive" };

export function itemStatus(i: Pick<InventoryItem, "is_active" | "quantity_in_stock" | "reorder_point">): ItemRow["status"] {
  if (!i.is_active) return "inactive";
  const q = Number(i.quantity_in_stock);
  if (q <= 0) return "out";
  if (Number(i.reorder_point) > 0 && q <= Number(i.reorder_point)) return "low";
  return "ok";
}

export type MovementRow = StockMovement & { item_name: string; unit: string };

export interface BusinessInventory {
  business: { id: string; name: string };
  items: ItemRow[];
  suppliers: Supplier[];
  movements: MovementRow[];
  movementTotal: number;
  summary: { active: number; stockValue: number; sellValue: number; low: number; out: number; planned: number };
}

/** Everything the Inventory page needs for one business. Row-level security decides access. */
export async function loadBusinessInventory(supabase: ServerClient, businessId: string, movementLimit = 50): Promise<BusinessInventory | null> {
  const { data: business } = await supabase.from("businesses").select("id, name").eq("id", businessId).maybeSingle();
  if (!business) return null;
  const [{ data: items }, { data: suppliers }, { data: movements, count }] = await Promise.all([
    supabase.from("inventory_items").select("*").eq("business_id", businessId).order("name"),
    supabase.from("suppliers").select("*").eq("business_id", businessId).order("name"),
    supabase.from("stock_movements").select("*", { count: "exact" }).eq("business_id", businessId)
      .order("created_at", { ascending: false }).limit(movementLimit),
  ]);
  const supplierName = new Map((suppliers ?? []).map((s) => [s.id, s.name]));
  const rows: ItemRow[] = ((items ?? []) as InventoryItem[]).map((i) => {
    const n = {
      ...i, unit_cost: Number(i.unit_cost), selling_price: Number(i.selling_price),
      quantity_in_stock: Number(i.quantity_in_stock), reorder_point: Number(i.reorder_point),
      planned_quantity: i.planned_quantity === null ? null : Number(i.planned_quantity),
    };
    return { ...n, supplier_name: i.supplier_id ? supplierName.get(i.supplier_id) ?? null : null, status: itemStatus(n) };
  });
  // Problems first, then by name; items no longer sold go last
  const order = { out: 0, low: 1, ok: 2, inactive: 3 } as const;
  rows.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));

  const itemById = new Map(rows.map((i) => [i.id, i]));
  const active = rows.filter((i) => i.is_active);
  return {
    business,
    items: rows,
    suppliers: (suppliers ?? []) as Supplier[],
    movements: ((movements ?? []) as StockMovement[]).map((m) => ({
      ...m, change: Number(m.change), quantity_after: Number(m.quantity_after),
      unit_cost: m.unit_cost === null ? null : Number(m.unit_cost),
      item_name: itemById.get(m.item_id)?.name ?? "Deleted item", unit: itemById.get(m.item_id)?.unit ?? "",
    })),
    movementTotal: count ?? 0,
    summary: {
      active: active.length,
      stockValue: Math.round(active.reduce((s, i) => s + i.quantity_in_stock * i.unit_cost, 0)),
      sellValue: Math.round(active.reduce((s, i) => s + i.quantity_in_stock * i.selling_price, 0)),
      low: active.filter((i) => i.status === "low").length,
      out: active.filter((i) => i.status === "out").length,
      planned: active.filter((i) => i.planned_quantity && i.quantity_in_stock === 0).length,
    },
  };
}

export interface IdeaStock {
  idea: { id: string; title: string; business_id: string | null };
  lines: IdeaInventoryLine[];
  notes: string | null;
  total: number;
  updatedAt: string | null;
}

/** The idea's starter stock list (current version of its Inventory section). */
export async function loadIdeaStock(supabase: ServerClient, ideaId: string): Promise<IdeaStock | null> {
  const { data: idea } = await supabase.from("business_ideas").select("id, title, business_id").eq("id", ideaId).maybeSingle();
  if (!idea) return null;
  const { data: section } = await supabase.from("idea_sections").select("current_version_id")
    .eq("idea_id", ideaId).eq("section_type", "inventory").maybeSingle();
  if (!section?.current_version_id) return { idea, lines: [], notes: null, total: 0, updatedAt: null };
  const [{ data: version }, { data: lines }] = await Promise.all([
    supabase.from("idea_section_versions").select("content, created_at").eq("id", section.current_version_id).maybeSingle(),
    supabase.from("idea_inventory_lines").select("*").eq("version_id", section.current_version_id).order("sort_order"),
  ]);
  const rows = ((lines ?? []) as IdeaInventoryLine[]).map((l) => ({ ...l, quantity: Number(l.quantity), unit_cost: Number(l.unit_cost) }));
  const notes = (version?.content as { notes?: unknown } | null)?.notes;
  return {
    idea, lines: rows, notes: typeof notes === "string" && notes.trim() ? notes : null,
    total: Math.round(rows.reduce((s, l) => s + l.quantity * l.unit_cost, 0)),
    updatedAt: version?.created_at ?? null,
  };
}
