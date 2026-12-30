import PDFDocument from "pdfkit";
import { SITE } from "@/lib/site";

/**
 * PDF documents (A4) with the built-in Helvetica font: BizMind header, headings,
 * paragraphs, bullet lists, key/value boxes and simple tables, page numbers.
 */

const GREEN = "#16a34a";
const TEXT = "#111827";
const MUTED = "#6b7280";
const LINE = "#e5e7eb";
const MARGIN = 50;

// The built-in fonts only know Western European letters: drop anything else (emoji, …)
const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
export function pdfText(s: unknown): string {
  return String(s ?? "")
    .replace(/[\u2010-\u2012]/g, "-").replace(/[\u2032]/g, "'").replace(/\u00a0/g, " ")
    .replace(/\*\*(.+?)\*\*/g, "$1") // markdown bold from AI text
    .split("").filter((c) => c.charCodeAt(0) <= 0xff || WIN_ANSI_EXTRA.includes(c)).join("")
    .replace(/[ \t]+\n/g, "\n").trim();
}

export const rwf = (n: number | string | null | undefined) =>
  n === null || n === undefined || n === "" ? "-" : `${Math.round(Number(n)).toLocaleString("en-US")} RWF`;

export class Pdf {
  doc: PDFKit.PDFDocument;
  private chunks: Buffer[] = [];
  private done: Promise<Buffer>;

  constructor(title: string, subtitle?: string) {
    this.doc = new PDFDocument({ size: "A4", margin: MARGIN, bufferPages: true, info: { Title: pdfText(title), Author: SITE.name, Creator: SITE.name } });
    this.doc.on("data", (c: Buffer) => this.chunks.push(c));
    this.done = new Promise((resolve) => this.doc.on("end", () => resolve(Buffer.concat(this.chunks))));

    const d = this.doc;
    d.font("Helvetica-Bold").fontSize(11).fillColor(GREEN).text(SITE.name, { continued: false });
    d.moveDown(0.6);
    d.font("Helvetica-Bold").fontSize(20).fillColor(TEXT).text(pdfText(title));
    if (subtitle) d.moveDown(0.2).font("Helvetica").fontSize(10).fillColor(MUTED).text(pdfText(subtitle));
    d.moveDown(0.5);
    this.rule();
  }

  private get width() { return this.doc.page.width - MARGIN * 2; }

  /** Starts a new page when less than `space` points are left. */
  private room(space: number) {
    if (this.doc.y + space > this.doc.page.height - MARGIN - 20) this.doc.addPage();
  }

  rule() {
    const y = this.doc.y + 4;
    this.doc.moveTo(MARGIN, y).lineTo(MARGIN + this.width, y).lineWidth(0.7).strokeColor(LINE).stroke();
    this.doc.y = y + 10;
    return this;
  }

  heading(text: string) {
    this.room(60);
    this.doc.moveDown(0.6).font("Helvetica-Bold").fontSize(14).fillColor(GREEN).text(pdfText(text), MARGIN);
    this.doc.moveDown(0.3);
    return this;
  }

  subheading(text: string) {
    this.room(40);
    this.doc.moveDown(0.3).font("Helvetica-Bold").fontSize(11).fillColor(TEXT).text(pdfText(text), MARGIN);
    this.doc.moveDown(0.15);
    return this;
  }

  paragraph(text: string | null | undefined, opts: { muted?: boolean } = {}) {
    const t = pdfText(text);
    if (!t) return this;
    this.room(30);
    this.doc.font("Helvetica").fontSize(10.5).fillColor(opts.muted ? MUTED : TEXT)
      .text(t, MARGIN, undefined, { width: this.width, lineGap: 2.5 });
    this.doc.moveDown(0.4);
    return this;
  }

  bullets(items: (string | null | undefined)[]) {
    const list = items.map(pdfText).filter(Boolean);
    if (!list.length) return this;
    this.doc.font("Helvetica").fontSize(10.5).fillColor(TEXT);
    for (const item of list) {
      this.room(20);
      const y = this.doc.y;
      this.doc.text("•", MARGIN + 4, y);
      this.doc.text(item, MARGIN + 18, y, { width: this.width - 18, lineGap: 2.5 });
      this.doc.moveDown(0.2);
    }
    this.doc.moveDown(0.3);
    return this;
  }

  /** Label / value pairs in two columns, e.g. "Startup cost: 1,200,000 RWF". */
  facts(pairs: [string, string | number | null | undefined][]) {
    const rows = pairs.filter(([, v]) => v !== null && v !== undefined && v !== "");
    if (!rows.length) return this;
    const labelW = Math.min(190, this.width * 0.4);
    for (const [k, v] of rows) {
      this.room(20);
      const y = this.doc.y;
      this.doc.font("Helvetica").fontSize(10).fillColor(MUTED).text(pdfText(k), MARGIN, y, { width: labelW - 8 });
      const yAfterLabel = this.doc.y;
      this.doc.font("Helvetica-Bold").fontSize(10.5).fillColor(TEXT).text(pdfText(v), MARGIN + labelW, y, { width: this.width - labelW });
      this.doc.y = Math.max(yAfterLabel, this.doc.y) + 3;
    }
    this.doc.moveDown(0.4);
    return this;
  }

  /** A simple table. `align`: "right" for numbers. Widths are fractions of the page width. */
  table(columns: { header: string; width: number; align?: "left" | "right" }[], rows: (string | number | null | undefined)[][], total?: (string | null)[]) {
    if (!rows.length) return this;
    const totalW = columns.reduce((s, c) => s + c.width, 0);
    const widths = columns.map((c) => (c.width / totalW) * this.width);
    const drawRow = (cells: (string | number | null | undefined)[], bold: boolean, shade?: string) => {
      const texts = cells.map((c) => pdfText(c ?? ""));
      this.doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(9.5);
      const h = Math.max(...texts.map((t, i) => this.doc.heightOfString(t || " ", { width: widths[i] - 8 }))) + 8;
      if (this.doc.y + h > this.doc.page.height - MARGIN - 20) {
        this.doc.addPage();
        if (!bold) drawRow(columns.map((c) => c.header), true, "#E8F5EC");
      }
      const y = this.doc.y;
      if (shade) this.doc.rect(MARGIN, y, this.width, h).fill(shade);
      let x = MARGIN;
      texts.forEach((t, i) => {
        this.doc.fillColor(TEXT).font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(9.5)
          .text(t, x + 4, y + 4, { width: widths[i] - 8, align: columns[i].align ?? "left" });
        x += widths[i];
      });
      this.doc.moveTo(MARGIN, y + h).lineTo(MARGIN + this.width, y + h).lineWidth(0.5).strokeColor(LINE).stroke();
      this.doc.y = y + h;
    };
    this.room(50);
    drawRow(columns.map((c) => c.header), true, "#E8F5EC");
    rows.forEach((r) => drawRow(r, false));
    if (total) drawRow(total, true, "#F3F4F6");
    this.doc.x = MARGIN;
    this.doc.moveDown(0.8);
    return this;
  }

  /** Footer on every page, then the finished file. */
  async finish(footerNote?: string): Promise<Buffer> {
    const range = this.doc.bufferedPageRange();
    const stamp = new Date().toISOString().slice(0, 10);
    for (let i = range.start; i < range.start + range.count; i++) {
      this.doc.switchToPage(i);
      const y = this.doc.page.height - MARGIN + 10;
      this.doc.page.margins.bottom = 0; // writing in the bottom margin must not add a page
      this.doc.font("Helvetica").fontSize(8).fillColor(MUTED)
        .text(pdfText(`${footerNote ? footerNote + " · " : ""}${SITE.name} · ${stamp}`), MARGIN, y, { width: this.width - 60, lineBreak: false })
        .text(`Page ${i - range.start + 1} of ${range.count}`, MARGIN + this.width - 60, y, { width: 60, align: "right", lineBreak: false });
    }
    this.doc.end();
    return this.done;
  }
}
