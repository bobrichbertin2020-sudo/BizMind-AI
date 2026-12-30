import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { Pdf } from "@/lib/export/pdf";
import { buildXlsx, fileResponse, today } from "@/lib/export/xlsx";
import { confidenceLabel, FACT_TYPE_LABEL, loadFacts, loadFilterOptions, readFilters } from "@/lib/market";
import { formatDate } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The checked market facts (with the same filters as the page) as PDF or Excel. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });

  const f = readFilters(Object.fromEntries(url.searchParams.entries()));
  const [{ facts }, options] = await Promise.all([loadFacts(supabase, f, 1000), loadFilterOptions(supabase)]);
  const chosen = [
    options.industries.find((i) => i.id === f.industry)?.name,
    options.cities.find((c) => c.id === f.city)?.name,
    f.type ? FACT_TYPE_LABEL[f.type] : null,
    f.q ? `"${f.q}"` : null,
  ].filter(Boolean).join(" · ") || "All facts";
  const sources = (x: (typeof facts)[number]) => x.sources.map((s) => `${s.name} (${s.url})`).join("; ");

  if (url.searchParams.get("format") === "xlsx") {
    const file = await buildXlsx([{
      name: "Market facts",
      columns: [
        { header: "Kind", width: 18 }, { header: "Title", width: 40 }, { header: "Fact", width: 80 },
        { header: "Industry", width: 18 }, { header: "City", width: 14 }, { header: "Source", width: 50 },
        { header: "Confidence", width: 30 }, { header: "Updated", kind: "date", width: 12 }, { header: "Check again after", kind: "date", width: 16 },
      ],
      rows: facts.map((x) => [
        FACT_TYPE_LABEL[x.insight_type] ?? x.insight_type, x.title, x.content, x.industry_name ?? "All", x.city_name ?? "All of Rwanda",
        sources(x), confidenceLabel(x.confidence), x.updated_at, x.valid_until,
      ]),
    }, {
      name: "About",
      columns: [{ header: "Item", width: 24 }, { header: "Value", width: 70 }],
      rows: [
        ["Filters", chosen], ["Facts", facts.length], ["Downloaded on", today()],
        ["Note", "Facts come only from sources the BizMind team checked. They can get old: check the date and the source."],
      ],
    }]);
    return fileResponse(file, `market-facts-${today()}`, "xlsx");
  }

  const pdf = new Pdf("Market facts", `Rwanda · ${chosen}`);
  pdf.paragraph("These facts come only from sources the BizMind team checked. They can get old: check the date and the source before you rely on them.", { muted: true });
  if (!facts.length) pdf.paragraph("No checked facts match these filters yet.", { muted: true });
  for (const type of Object.keys(FACT_TYPE_LABEL)) {
    const group = facts.filter((x) => x.insight_type === type);
    if (!group.length) continue;
    pdf.heading(FACT_TYPE_LABEL[type]);
    for (const x of group) {
      pdf.subheading(x.title);
      pdf.paragraph(x.content);
      pdf.paragraph([
        [x.industry_name, x.city_name].filter(Boolean).join(" · ") || "All of Rwanda",
        `Source: ${x.sources.map((s) => s.name).join(", ") || "BizMind research team"}`,
        confidenceLabel(x.confidence), `Updated ${formatDate(x.updated_at)}`,
      ].join(" · "), { muted: true });
    }
  }
  if (facts.some((x) => x.sources.length)) {
    pdf.heading("Sources");
    pdf.bullets([...new Map(facts.flatMap((x) => x.sources).map((s) => [s.url, `${s.name}: ${s.url}`])).values()]);
  }
  return fileResponse(await pdf.finish("Market facts"), `market-facts-${today()}`, "pdf");
}
