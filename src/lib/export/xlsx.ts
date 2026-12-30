import writeXlsxFile, { type Row, type SheetData } from "write-excel-file/node";

/**
 * Excel downloads. Each sheet: column headers + rows of plain values.
 * Money columns use "#,##0" (RWF has no cents in practice), dates show as dates.
 */

export type XlsxColumn = { header: string; width?: number; kind?: "text" | "money" | "number" | "date" | "datetime" | "yesno" };
export type XlsxSheet = { name: string; columns: XlsxColumn[]; rows: unknown[][] };

const FORMAT: Partial<Record<NonNullable<XlsxColumn["kind"]>, string>> = {
  money: "#,##0",
  number: "#,##0.##",
  date: "yyyy-mm-dd",
  datetime: "yyyy-mm-dd hh:mm",
};

function cell(value: unknown, kind: XlsxColumn["kind"] = "text") {
  if (value === null || value === undefined || value === "") return null;
  if (kind === "money" || kind === "number") {
    const n = Number(value);
    return Number.isFinite(n) ? { value: n, type: Number, format: FORMAT[kind] } : { value: String(value), type: String };
  }
  if (kind === "date" || kind === "datetime") {
    const d = value instanceof Date ? value : new Date(String(value).length === 10 ? `${value}T00:00:00Z` : String(value));
    return Number.isNaN(d.getTime()) ? { value: String(value), type: String } : { value: d, type: Date, format: FORMAT[kind] };
  }
  if (kind === "yesno") return { value: value ? "Yes" : "No", type: String };
  // A real number in a text column stays a number, so Excel can add it up
  if (typeof value === "number" && Number.isFinite(value)) return { value, type: Number, format: FORMAT.number };
  // Text: never let a cell start a formula (=, +, -, @) when opened in Excel
  const s = typeof value === "object" ? JSON.stringify(value) : String(value);
  return { value: /^[=+\-@\t\r]/.test(s) ? `'${s}` : s, type: String };
}

export async function buildXlsx(sheets: XlsxSheet[]): Promise<Buffer> {
  const data = sheets.map((sh) => {
    const header: Row = sh.columns.map((c) => ({ value: c.header, fontWeight: "bold", backgroundColor: "#E8F5EC" }));
    const body = sh.rows.map((r) => sh.columns.map((c, i) => cell(r[i], c.kind))) as Row[];
    return {
      data: [header, ...body] as SheetData,
      sheet: sh.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31),
      columns: sh.columns.map((c) => ({ width: c.width ?? Math.min(40, Math.max(12, c.header.length + 2)) })),
      stickyRowsCount: 1,
    };
  });
  return writeXlsxFile(data).toBuffer();
}

/** A file name safe for every system: letters, digits, dashes. */
export function safeFileName(name: string, fallback = "export"): string {
  const s = name.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 60);
  return s || fallback;
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function fileResponse(body: Buffer, fileName: string, type: "xlsx" | "pdf"): Response {
  const mime = type === "xlsx"
    ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    : "application/pdf";
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `attachment; filename="${fileName}.${type}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
