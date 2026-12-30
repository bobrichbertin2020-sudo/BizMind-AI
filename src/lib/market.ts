// Explore Markets: checked market facts (from documents staff approved, or written by
// staff) and the market research of the user's own ideas.

import type { createClient } from "@/lib/supabase/server";
import { parseStoredContent, type MarketContent } from "@/lib/idea-sections";
import type { Database } from "@/types/database";

type ServerClient = Awaited<ReturnType<typeof createClient>>;
export type MarketFact = Database["public"]["Functions"]["market_facts"]["Returns"][number];

export const FACT_TYPES = ["price", "demand", "regulation", "trend", "other"] as const;
export type FactType = (typeof FACT_TYPES)[number];
export const FACT_TYPE_LABEL: Record<string, string> = {
  price: "Prices & costs", demand: "Demand & customers", regulation: "Rules & licences", trend: "Trends", other: "Other",
};

/** Confidence 0–1 as plain words. */
export function confidenceLabel(c: number) {
  if (c >= 0.8) return "High confidence";
  if (c >= 0.5) return "Medium confidence";
  return "Low confidence: check before relying on it";
}

export type MarketFilters = { industry: string | null; city: string | null; type: FactType | null; q: string | null };
const uuidRe = /^[0-9a-f-]{36}$/i;

export function readFilters(sp: Record<string, string | undefined>): MarketFilters {
  const q = (sp.q ?? "").trim().slice(0, 80).replace(/[%_\\]/g, " ").trim();
  return {
    industry: sp.industry && uuidRe.test(sp.industry) ? sp.industry : null,
    city: sp.city && uuidRe.test(sp.city) ? sp.city : null,
    type: (FACT_TYPES as readonly string[]).includes(sp.type ?? "") ? (sp.type as FactType) : null,
    q: q || null,
  };
}

export function filterQuery(f: MarketFilters) {
  const p = new URLSearchParams();
  if (f.industry) p.set("industry", f.industry);
  if (f.city) p.set("city", f.city);
  if (f.type) p.set("type", f.type);
  if (f.q) p.set("q", f.q);
  return p.toString();
}

export async function loadFacts(supabase: ServerClient, f: MarketFilters, limit = 200) {
  const { data, error } = await supabase.rpc("market_facts", {
    p_country: "RW", p_industry: f.industry, p_city: f.city, p_type: f.type, p_search: f.q, p_general: true, p_limit: limit,
  });
  const facts = ((data ?? []) as MarketFact[]).map((x) => ({ ...x, confidence: Number(x.confidence), sources: Array.isArray(x.sources) ? x.sources : [] }));
  // "For you": matches the chosen industry / city. "All of Rwanda": general facts.
  const specific = facts.filter((x) => (f.industry && x.industry_id === f.industry) || (f.city && x.city_id === f.city));
  const general = facts.filter((x) => !specific.includes(x));
  return { facts, specific, general, error: error?.message ?? null };
}

export async function loadFilterOptions(supabase: ServerClient) {
  const [{ data: industries }, { data: cities }] = await Promise.all([
    supabase.from("industries").select("id, name").eq("is_active", true).order("name"),
    supabase.from("cities").select("id, name, district").eq("country_code", "RW").eq("is_active", true).order("name"),
  ]);
  return {
    industries: (industries ?? []) as { id: string; name: string }[],
    cities: (cities ?? []) as { id: string; name: string; district: string | null }[],
  };
}

export type IdeaMarket = {
  id: string; title: string; location: string | null; industry: string | null;
  status: string; versionNo: number | null; content: MarketContent | null;
};

/** The market research section of each of the user's ideas. */
export async function loadIdeaMarkets(supabase: ServerClient, userId: string): Promise<IdeaMarket[]> {
  const { data: ideas } = await supabase.from("business_ideas").select("id, title, location, industry_name")
    .eq("user_id", userId).neq("status", "ARCHIVED").order("updated_at", { ascending: false });
  const ids = (ideas ?? []).map((i) => i.id);
  if (!ids.length) return [];
  const { data: sections } = await supabase.from("idea_sections").select("idea_id, status, current_version_id")
    .in("idea_id", ids).eq("section_type", "market");
  const vIds = (sections ?? []).map((s) => s.current_version_id).filter((x): x is string => !!x);
  const { data: versions } = vIds.length
    ? await supabase.from("idea_section_versions").select("id, version_no, content").in("id", vIds)
    : { data: [] };
  const vById = new Map((versions ?? []).map((v) => [v.id, v]));
  const sById = new Map((sections ?? []).map((s) => [s.idea_id, s]));
  return (ideas ?? []).map((i) => {
    const s = sById.get(i.id);
    const v = s?.current_version_id ? vById.get(s.current_version_id) : undefined;
    return {
      id: i.id, title: i.title, location: i.location, industry: i.industry_name,
      status: s?.status ?? "pending", versionNo: v?.version_no ?? null,
      content: v ? parseStoredContent("market", v.content) : null,
    };
  });
}
