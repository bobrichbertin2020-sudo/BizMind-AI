import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { Pdf, rwf } from "@/lib/export/pdf";
import { buildXlsx, fileResponse, safeFileName, today } from "@/lib/export/xlsx";
import { loadBusinessInventory, loadIdeaStock, MOVEMENT_LABEL, qty } from "@/lib/inventory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidRe = /^[0-9a-f-]{36}$/i;
const STATUS = { ok: "OK", low: "Low stock", out: "Out of stock", inactive: "Not in use" } as const;

/**
 * Inventory report. ?business=<id> (items, history, suppliers) or ?idea=<id> (starter stock plan),
 * and &format=pdf|xlsx. Row-level security decides who may read it.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const format = url.searchParams.get("format") === "xlsx" ? "xlsx" : "pdf";
  const businessId = url.searchParams.get("business");
  const ideaId = url.searchParams.get("idea");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });

  if (businessId && uuidRe.test(businessId)) {
    const data = await loadBusinessInventory(supabase, businessId, 5000);
    if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const { business, items, movements, suppliers, summary: s } = data;
    const file = `${safeFileName(business.name, "business")}-inventory`;

    if (format === "xlsx") {
      return fileResponse(await buildXlsx([
        {
          name: "Summary",
          columns: [{ header: "Item", width: 32 }, { header: "Value", width: 24 }],
          rows: [
            ["Business", business.name], ["Items in use", s.active], ["Stock value at buying price (RWF)", s.stockValue],
            ["Stock value at selling price (RWF)", s.sellValue], ["Low stock", s.low], ["Out of stock", s.out], ["Downloaded on", today()],
          ],
        },
        {
          name: "Items",
          columns: [
            { header: "Item", width: 28 }, { header: "Group", width: 16 }, { header: "Code", width: 12 }, { header: "In stock", kind: "number", width: 11 },
            { header: "Unit", width: 9 }, { header: "Warn at", kind: "number", width: 9 }, { header: "Status", width: 13 },
            { header: "Buying price (RWF)", kind: "money", width: 16 }, { header: "Selling price (RWF)", kind: "money", width: 16 },
            { header: "Stock value (RWF)", kind: "money", width: 16 }, { header: "Supplier", width: 20 }, { header: "Notes", width: 30 },
          ],
          rows: items.map((i) => [i.name, i.category, i.sku, i.quantity_in_stock, i.unit, i.reorder_point, STATUS[i.status],
            i.unit_cost, i.selling_price, Math.round(i.quantity_in_stock * i.unit_cost * 100) / 100, i.supplier_name, i.description]),
        },
        {
          name: "Stock history",
          columns: [
            { header: "Date", kind: "date", width: 12 }, { header: "Item", width: 28 }, { header: "What", width: 15 },
            { header: "Change", kind: "number", width: 10 }, { header: "Then in stock", kind: "number", width: 13 }, { header: "Unit", width: 9 },
            { header: "Price each (RWF)", kind: "money", width: 15 }, { header: "Money recorded", kind: "yesno", width: 14 }, { header: "Note", width: 30 },
            { header: "Saved at", kind: "datetime", width: 18 },
          ],
          rows: movements.map((m) => [m.movement_date, m.item_name, MOVEMENT_LABEL[m.kind], m.change, m.quantity_after, m.unit,
            m.unit_cost, !!m.transaction_id, m.note, m.created_at]),
        },
        {
          name: "Suppliers",
          columns: [{ header: "Name", width: 26 }, { header: "Phone", width: 16 }, { header: "Email", width: 26 }, { header: "Where", width: 26 }, { header: "Notes", width: 30 }],
          rows: suppliers.map((r) => [r.name, r.phone, r.email, r.address, r.notes]),
        },
      ]), file, "xlsx");
    }

    const pdf = new Pdf(business.name, "Inventory");
    pdf.heading("Summary");
    pdf.facts([
      ["Items in use", s.active], ["Stock value (buying price)", rwf(s.stockValue)], ["Stock value (selling price)", rwf(s.sellValue)],
      ["Low stock", s.low], ["Out of stock", s.out],
    ]);
    const problems = items.filter((i) => i.status === "low" || i.status === "out");
    if (problems.length) {
      pdf.subheading("Buy soon");
      pdf.table(
        [{ header: "Item", width: 2 }, { header: "In stock", width: 1, align: "right" }, { header: "Warn at", width: 0.9, align: "right" }, { header: "Supplier", width: 1.4 }],
        problems.map((i) => [i.name, `${qty(i.quantity_in_stock)} ${i.unit}`, qty(i.reorder_point), i.supplier_name ?? "-"]),
      );
    }
    pdf.heading("Items");
    if (!items.length) pdf.paragraph("No items yet.", { muted: true });
    else pdf.table(
      [{ header: "Item", width: 2 }, { header: "In stock", width: 1.1, align: "right" }, { header: "Buy price", width: 1.1, align: "right" },
        { header: "Sell price", width: 1.1, align: "right" }, { header: "Value", width: 1.2, align: "right" }, { header: "Status", width: 0.9 }],
      items.map((i) => [i.name, `${qty(i.quantity_in_stock)} ${i.unit}`, rwf(i.unit_cost), rwf(i.selling_price),
        rwf(i.quantity_in_stock * i.unit_cost), STATUS[i.status]]),
      ["Total", null, null, null, rwf(s.stockValue), null],
    );
    if (movements.length) {
      pdf.heading("Stock history (latest 100)");
      pdf.table(
        [{ header: "Date", width: 0.9 }, { header: "Item", width: 1.8 }, { header: "What", width: 1 }, { header: "Change", width: 0.9, align: "right" },
          { header: "Then", width: 0.9, align: "right" }, { header: "Note", width: 1.6 }],
        movements.slice(0, 100).map((m) => [m.movement_date, m.item_name, MOVEMENT_LABEL[m.kind],
          `${m.change > 0 ? "+" : ""}${qty(m.change)}`, `${qty(m.quantity_after)} ${m.unit}`, m.note ?? ""]),
      );
    }
    if (suppliers.length) {
      pdf.heading("Suppliers");
      pdf.table(
        [{ header: "Name", width: 1.6 }, { header: "Phone", width: 1.1 }, { header: "Where", width: 1.6 }, { header: "Notes", width: 1.6 }],
        suppliers.map((r) => [r.name, r.phone ?? "", r.address ?? "", r.notes ?? ""]),
      );
    }
    return fileResponse(await pdf.finish(business.name), file, "pdf");
  }

  if (ideaId && uuidRe.test(ideaId)) {
    const data = await loadIdeaStock(supabase, ideaId);
    if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const { idea, lines, notes, total } = data;
    const file = `${safeFileName(idea.title, "idea")}-starter-stock`;
    if (format === "xlsx") {
      return fileResponse(await buildXlsx([{
        name: "Starter stock",
        columns: [
          { header: "Item", width: 28 }, { header: "Group", width: 16 }, { header: "Quantity", kind: "number", width: 10 }, { header: "Unit", width: 9 },
          { header: "Price each (RWF)", kind: "money", width: 16 }, { header: "Total (RWF)", kind: "money", width: 16 }, { header: "Where to buy", width: 30 },
        ],
        rows: [
          ...lines.map((l) => [l.name, l.category, l.quantity, l.unit, l.unit_cost, Math.round(l.quantity * l.unit_cost * 100) / 100, l.supplier_hint]),
          ["Total", null, null, null, null, total, null],
        ],
      }]), file, "xlsx");
    }
    const pdf = new Pdf(idea.title, "Starter stock plan");
    pdf.paragraph("The stock, equipment and supplies this idea needs to start. This is a plan, not real stock.", { muted: true });
    if (!lines.length) pdf.paragraph("No starter stock list yet.", { muted: true });
    else pdf.table(
      [{ header: "Item", width: 2 }, { header: "Quantity", width: 1, align: "right" }, { header: "Price each", width: 1.1, align: "right" },
        { header: "Total", width: 1.2, align: "right" }, { header: "Where to buy", width: 1.6 }],
      lines.map((l) => [l.name, `${qty(l.quantity)} ${l.unit ?? ""}`, rwf(l.unit_cost), rwf(l.quantity * l.unit_cost), l.supplier_hint ?? ""]),
      ["Total", null, null, rwf(total), null],
    );
    if (notes) { pdf.subheading("Notes"); pdf.paragraph(notes); }
    return fileResponse(await pdf.finish(idea.title), file, "pdf");
  }

  return NextResponse.json({ error: "Choose a business or an idea" }, { status: 400 });
}
