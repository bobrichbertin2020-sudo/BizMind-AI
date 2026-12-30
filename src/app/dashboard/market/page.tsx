import Link from "next/link";
import { redirect } from "next/navigation";
import { ExternalLink, Lightbulb, MessageSquare, Search, ShieldCheck, TrendingUp } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/admin/action-form";
import { DownloadButton } from "@/components/shared/download-button";
import {
  confidenceLabel, FACT_TYPE_LABEL, FACT_TYPES, filterQuery, loadFacts, loadFilterOptions, loadIdeaMarkets, readFilters,
  type IdeaMarket, type MarketFact,
} from "@/lib/market";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Explore Markets" };
export const dynamic = "force-dynamic";

export default async function MarketPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const f = readFilters(sp);
  const [{ facts, specific, general, error }, options, ideas] = await Promise.all([
    loadFacts(supabase, f), loadFilterOptions(supabase), loadIdeaMarkets(supabase, user.id),
  ]);
  const industryName = options.industries.find((i) => i.id === f.industry)?.name;
  const cityName = options.cities.find((c) => c.id === f.city)?.name;
  const forWhat = [industryName, cityName].filter(Boolean).join(" in ");
  const filtered = !!(f.industry || f.city || f.type || f.q);
  const qs = filterQuery(f);

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Explore Markets</h1>
          <p className="mt-1 text-sm text-muted-foreground">Checked facts about prices, customers, rules and trends in Rwanda, and the market research of your ideas.</p>
        </div>
        {facts.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <DownloadButton href={`/api/export/market?format=pdf${qs ? `&${qs}` : ""}`} kind="pdf" label="PDF" />
            <DownloadButton href={`/api/export/market?format=xlsx${qs ? `&${qs}` : ""}`} kind="excel" label="Excel" />
          </div>
        )}
      </div>

      {/* Filters: a plain form, so it works even before the page's scripts load */}
      <Card>
        <CardContent className="p-4">
          <form method="get" className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1.3fr_auto]">
            <div className="flex flex-col gap-1">
              <Label htmlFor="m-industry" className="text-xs">Industry</Label>
              <NativeSelect id="m-industry" name="industry" defaultValue={f.industry ?? ""} className="w-full">
                <option value="">All industries</option>
                {options.industries.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="m-city" className="text-xs">City</Label>
              <NativeSelect id="m-city" name="city" defaultValue={f.city ?? ""} className="w-full">
                <option value="">All of Rwanda</option>
                {options.cities.map((c) => <option key={c.id} value={c.id}>{c.name}{c.district && c.district !== c.name ? ` (${c.district})` : ""}</option>)}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="m-type" className="text-xs">Kind of fact</Label>
              <NativeSelect id="m-type" name="type" defaultValue={f.type ?? ""} className="w-full">
                <option value="">All kinds</option>
                {FACT_TYPES.map((t) => <option key={t} value={t}>{FACT_TYPE_LABEL[t]}</option>)}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="m-q" className="text-xs">Search</Label>
              <Input id="m-q" name="q" defaultValue={f.q ?? ""} placeholder="e.g. maize, rent, licence" maxLength={80} />
            </div>
            <div className="flex gap-2">
              <Button type="submit"><Search className="h-4 w-4" /> Show</Button>
              {filtered && <Link href="/dashboard/market"><Button type="button" variant="outline">Clear</Button></Link>}
            </div>
          </form>
        </CardContent>
      </Card>

      <section className="space-y-3">
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p className="text-xs text-muted-foreground">
            These facts come only from sources our team checked. BizMind never makes up market facts here: when there is no checked fact, this page says so.
            Facts can get old, so check the date and the source.
          </p>
        </div>
        {error && <p className="text-sm text-destructive">Couldn&apos;t load market facts. Please try again.</p>}

        {facts.length === 0 ? (
          <Card className="border-dashed"><CardContent className="space-y-3 p-6 text-sm">
            <p className="font-medium">No checked market facts {filtered ? "match what you chose" : "yet"}.</p>
            <p className="text-muted-foreground">
              {filtered ? "Try fewer filters, or another industry or city." : "Our team adds facts as they check new sources."}{" "}
              You can still ask BizMind. It will tell you when an answer is general advice and not a checked fact.
            </p>
            <div className="flex flex-wrap gap-2">
              {filtered && <Link href="/dashboard/market"><Button size="sm" variant="outline">Show all facts</Button></Link>}
              <Link href={`/dashboard/chat?prompt=${encodeURIComponent(`What do I need to know about the market${forWhat ? ` for ${forWhat}` : ""} in Rwanda? Say clearly which parts are checked facts and which are general advice.`)}`}>
                <Button size="sm"><MessageSquare className="h-4 w-4" /> Ask BizMind</Button>
              </Link>
            </div>
          </CardContent></Card>
        ) : (
          <>
            {(f.industry || f.city) && (
              <FactGroup title={`For ${forWhat}`} empty={`No facts just for ${forWhat} yet. The facts below are for all of Rwanda.`} facts={specific} />
            )}
            <FactGroup title={f.industry || f.city ? "For all of Rwanda" : `${facts.length} checked fact${facts.length === 1 ? "" : "s"}`} facts={general} />
          </>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-base font-semibold"><Lightbulb className="h-4 w-4 text-primary" /> Market research of my ideas</h2>
        {ideas.length === 0 ? (
          <Card className="border-dashed"><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <p className="text-muted-foreground">Save a business idea from the chat and BizMind researches its market: customers, demand, competitors and prices.</p>
            <Link href="/dashboard/chat"><Button size="sm"><MessageSquare className="h-4 w-4" /> Find an idea</Button></Link>
          </CardContent></Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">{ideas.map((i) => <IdeaMarketCard key={i.id} i={i} />)}</div>
        )}
      </section>
    </div>
  );
}

function FactGroup({ title, facts, empty }: { title: string; facts: MarketFact[]; empty?: string }) {
  return (
    <div className="space-y-2">
      <h2 className="flex items-center gap-2 text-base font-semibold"><TrendingUp className="h-4 w-4 text-primary" /> {title}</h2>
      {facts.length === 0 ? <p className="text-sm text-muted-foreground">{empty ?? "None."}</p> : (
        <div className="grid gap-3 md:grid-cols-2">{facts.map((x) => <FactCard key={x.id} x={x} />)}</div>
      )}
    </div>
  );
}

function FactCard({ x }: { x: MarketFact }) {
  const prompt = `About this market fact: "${x.title.slice(0, 120)}" — ${x.content.slice(0, 250)}. What does it mean for my business, and what should I do?`;
  return (
    <Card className="flex flex-col">
      <CardHeader className="space-y-2 pb-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">{FACT_TYPE_LABEL[x.insight_type] ?? x.insight_type}</Badge>
          {x.industry_name && <Badge variant="outline">{x.industry_name}</Badge>}
          {x.city_name && <Badge variant="outline">{x.city_name}</Badge>}
        </div>
        <CardTitle className="text-base leading-snug">{x.title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 text-sm">
        <p className="flex-1 whitespace-pre-wrap leading-relaxed">{x.content}</p>
        <div className="space-y-1 text-xs text-muted-foreground">
          <p>
            Source:{" "}
            {x.sources.length ? x.sources.map((s, i) => (
              <span key={s.url}>
                {i > 0 && ", "}
                {/^https?:\/\//i.test(s.url) ? (
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-primary hover:underline">
                    {s.name}<ExternalLink className="h-3 w-3" />
                  </a>
                ) : s.name}
              </span>
            )) : "our research team"}
          </p>
          <p>
            {x.origin === "staff" ? "Written by our team" : "Summarised by BizMind from a checked document"} · {confidenceLabel(x.confidence)} · Updated {formatDate(x.updated_at)}
            {x.valid_until && ` · Check again after ${formatDate(x.valid_until)}`}
          </p>
        </div>
        <Link href={`/dashboard/chat?prompt=${encodeURIComponent(prompt.slice(0, 500))}`}>
          <Button size="sm" variant="outline"><MessageSquare className="h-4 w-4" /> Ask BizMind about this</Button>
        </Link>
      </CardContent>
    </Card>
  );
}

function IdeaMarketCard({ i }: { i: IdeaMarket }) {
  const c = i.content;
  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{i.title}</CardTitle>
        <CardDescription>{[i.industry, i.location].filter(Boolean).join(" · ") || "Idea"}{i.versionNo ? ` · version ${i.versionNo}` : ""}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 text-sm">
        {c ? (
          <>
            <p className="line-clamp-3 text-muted-foreground">{c.summary || c.demand || "No summary."}</p>
            <dl className="grid grid-cols-2 gap-2 text-xs">
              <div><dt className="text-muted-foreground">Customer groups</dt><dd className="font-medium">{c.customer_segments.length || "—"}</dd></div>
              <div><dt className="text-muted-foreground">Competitors found</dt><dd className="font-medium">{c.competition.length || "—"}</dd></div>
            </dl>
            {c.competition.length > 0 && (
              <p className="text-xs text-muted-foreground">Competitors: {c.competition.slice(0, 3).map((x) => x.name).join(", ")}{c.competition.length > 3 ? "…" : ""}</p>
            )}
          </>
        ) : (
          <p className="text-muted-foreground">
            {i.status === "generating" ? "BizMind is researching this market now." : "The market research isn't written yet. Open the idea to create it."}
          </p>
        )}
        <div className="mt-auto flex flex-wrap gap-2">
          <Link href={`/dashboard/ideas/${i.id}?tab=market`}><Button size="sm">Open</Button></Link>
          {c && <DownloadButton href={`/api/export/ideas/${i.id}/pdf`} kind="pdf" label="PDF" />}
        </div>
      </CardContent>
    </Card>
  );
}
