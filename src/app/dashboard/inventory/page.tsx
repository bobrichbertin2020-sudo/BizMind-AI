import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, MessageSquare, Package, Store } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DownloadButton } from "@/components/shared/download-button";
import { FinancePicker, type PickerItem } from "@/components/finance/finance-picker";
import { ItemsPanel, SuppliersPanel } from "@/components/inventory/inventory-panels";
import { loadBusinessInventory, loadIdeaStock, MOVEMENT_LABEL, qty, type BusinessInventory, type IdeaStock } from "@/lib/inventory";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Inventory" };
export const dynamic = "force-dynamic";

const rwf = (n: number) => `${Math.round(n).toLocaleString("en-US")} RWF`;
const uuidRe = /^[0-9a-f-]{36}$/i;

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ business?: string; idea?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const [{ data: businesses }, { data: ideas }] = await Promise.all([
    supabase.from("businesses").select("id, name").eq("owner_id", user.id).order("created_at", { ascending: false }),
    supabase.from("business_ideas").select("id, title").eq("user_id", user.id).neq("status", "ARCHIVED").order("updated_at", { ascending: false }),
  ]);
  const items: PickerItem[] = [
    ...(businesses ?? []).map((b) => ({ kind: "business" as const, id: b.id, name: b.name })),
    ...(ideas ?? []).map((i) => ({ kind: "idea" as const, id: i.id, name: i.title })),
  ];

  let current: { kind: "business" | "idea"; id: string } | null =
    sp.business && uuidRe.test(sp.business) ? { kind: "business", id: sp.business }
      : sp.idea && uuidRe.test(sp.idea) ? { kind: "idea", id: sp.idea }
        : items[0] ? { kind: items[0].kind, id: items[0].id } : null;

  const header = (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Inventory</h1>
      <p className="mt-1 text-sm text-muted-foreground">What you have in stock, what is running low, and who you buy from.</p>
    </div>
  );

  if (!current) {
    return (
      <div className="max-w-5xl space-y-6">
        {header}
        <Card className="border-2 border-dashed">
          <CardContent className="flex flex-col items-center gap-4 py-14 text-center">
            <Package className="h-10 w-10 text-primary" />
            <div>
              <CardTitle className="mb-2 text-lg">Nothing to show yet</CardTitle>
              <CardDescription className="max-w-md">
                Add your business to track your stock, or save a business idea from the chat to see what stock it needs to start.
              </CardDescription>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Link href="/dashboard/business/new"><Button><Store className="h-4 w-4" /> Add my business</Button></Link>
              <Link href="/dashboard/chat"><Button variant="outline"><MessageSquare className="h-4 w-4" /> Find an idea with BizMind</Button></Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const business = current.kind === "business" ? await loadBusinessInventory(supabase, current.id) : null;
  const idea = current.kind === "idea" ? await loadIdeaStock(supabase, current.id) : null;
  if (!business && !idea) current = null;
  if (business && !items.some((i) => i.id === business.business.id)) items.unshift({ kind: "business", id: business.business.id, name: business.business.name });

  return (
    <div className="max-w-5xl space-y-6">
      {header}
      {current ? (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <FinancePicker items={items} current={current} path="/dashboard/inventory" label="Show stock for" showPeriod={false}
            businessGroup="My businesses (real stock)" ideaGroup="My ideas (starter stock plan)" />
          {business && business.items.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <DownloadButton href={`/api/export/inventory?business=${business.business.id}&format=pdf`} kind="pdf" label="PDF report" />
              <DownloadButton href={`/api/export/inventory?business=${business.business.id}&format=xlsx`} kind="excel" label="Excel" />
            </div>
          )}
          {idea && idea.lines.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <DownloadButton href={`/api/export/inventory?idea=${idea.idea.id}&format=pdf`} kind="pdf" label="PDF" />
              <DownloadButton href={`/api/export/inventory?idea=${idea.idea.id}&format=xlsx`} kind="excel" label="Excel" />
            </div>
          )}
        </div>
      ) : (
        <Card><CardContent className="space-y-3 p-6 text-sm">
          <p>This business or idea wasn&apos;t found, or you can&apos;t open it.</p>
          <Link href="/dashboard/inventory"><Button size="sm" variant="outline">Show my stock</Button></Link>
        </CardContent></Card>
      )}
      {business && <BusinessView data={business} />}
      {idea && <IdeaView data={idea} />}
    </div>
  );
}

function Tile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "warn" | "bad" }) {
  const color = tone === "bad" ? "text-red-600 dark:text-red-400" : tone === "warn" ? "text-amber-700 dark:text-amber-300" : "";
  return (
    <Card><CardContent className="p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${color}`}>{value}</p>
      {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
    </CardContent></Card>
  );
}

function BusinessView({ data }: { data: BusinessInventory }) {
  const { business, items, suppliers, movements, movementTotal, summary: s } = data;
  const problems = items.filter((i) => i.status === "low" || i.status === "out");
  const askPrompt = problems.length
    ? `My business "${business.name}" is low on: ${problems.slice(0, 8).map((i) => `${i.name} (${qty(i.quantity_in_stock)} ${i.unit} left)`).join(", ")}. How much should I reorder, and how can I avoid running out?`
    : `How should I manage stock for my business "${business.name}" so I don't run out or waste money?`;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Items in use" value={String(s.active)} />
        <Tile label="Stock value (buying price)" value={rwf(s.stockValue)} note={s.sellValue > 0 ? `Sells for about ${rwf(s.sellValue)}` : undefined} />
        <Tile label="Low stock" value={String(s.low)} tone={s.low ? "warn" : undefined} />
        <Tile label="Out of stock" value={String(s.out)} tone={s.out ? "bad" : undefined} />
      </div>

      {problems.length > 0 && (
        <Card className="border-amber-300 dark:border-amber-800">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" aria-hidden />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">Buy soon</p>
              <p className="text-muted-foreground">
                {problems.slice(0, 6).map((i) => `${i.name}: ${qty(i.quantity_in_stock)} ${i.unit} left`).join(" · ")}
                {problems.length > 6 ? ` · and ${problems.length - 6} more` : ""}
              </p>
            </div>
            <Link href={`/dashboard/chat?business=${business.id}&prompt=${encodeURIComponent(askPrompt.slice(0, 500))}`}>
              <Button size="sm" variant="outline"><MessageSquare className="h-4 w-4" /> Ask BizMind</Button>
            </Link>
          </CardContent>
        </Card>
      )}
      {s.planned > 0 && (
        <p className="text-sm text-muted-foreground">
          {s.planned} item{s.planned === 1 ? " comes" : "s come"} from your idea&apos;s starter list. Press &quot;In&quot; when you buy {s.planned === 1 ? "it" : "them"}.
        </p>
      )}

      <ItemsPanel businessId={business.id} items={items} suppliers={suppliers} />

      <Card>
        <CardHeader><CardTitle className="text-sm">Stock history</CardTitle></CardHeader>
        <CardContent>
          {movements.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Every stock in, out and count shows here.</p>
          ) : (
            <div className="divide-y">
              {movements.map((m) => (
                <div key={m.id} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{m.item_name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {MOVEMENT_LABEL[m.kind]} · {formatDate(m.movement_date)}
                      {m.unit_cost ? ` · ${rwf(m.unit_cost)} each` : ""}
                      {m.transaction_id ? " · money recorded" : ""}
                      {m.note && m.note !== MOVEMENT_LABEL[m.kind] ? ` · ${m.note}` : ""}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={`text-sm font-semibold tabular-nums ${m.change > 0 ? "text-green-600 dark:text-green-400" : m.change < 0 ? "text-red-600 dark:text-red-400" : ""}`}>
                      {m.change > 0 ? "+" : ""}{qty(m.change)} {m.unit}
                    </p>
                    <p className="text-xs text-muted-foreground">then {qty(m.quantity_after)}</p>
                  </div>
                </div>
              ))}
              {movementTotal > movements.length && (
                <p className="pt-3 text-center text-xs text-muted-foreground">Showing the latest {movements.length} of {movementTotal}. Download Excel to see them all.</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <SuppliersPanel businessId={business.id} suppliers={suppliers} />
    </>
  );
}

function IdeaView({ data }: { data: IdeaStock }) {
  const { idea, lines, notes, total } = data;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Starter stock for {idea.title}</CardTitle>
        <CardDescription>
          The stock, equipment and supplies this idea needs to start. This is a plan, not real stock.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {lines.length === 0 ? (
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">BizMind has not made a starter stock list for this idea yet.</p>
            <Link href={`/dashboard/ideas/${idea.id}?tab=inventory`}><Button size="sm">Open the idea</Button></Link>
          </div>
        ) : (
          <>
            <div className="divide-y">
              {lines.map((l) => (
                <div key={l.id} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{l.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {[l.category, `${qty(l.quantity)} ${l.unit ?? ""} × ${rwf(l.unit_cost)}`, l.supplier_hint ? `Where: ${l.supplier_hint}` : null].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-semibold tabular-nums">{rwf(l.quantity * l.unit_cost)}</p>
                </div>
              ))}
              <div className="flex items-center justify-between pt-3 text-sm font-semibold">
                <span>Total</span><span className="tabular-nums">{rwf(total)}</span>
              </div>
            </div>
            {notes && <p className="text-sm text-muted-foreground">{notes}</p>}
            <div className="flex flex-wrap gap-2">
              <Link href={`/dashboard/ideas/${idea.id}?tab=inventory`}><Button size="sm" variant="outline">Open the idea</Button></Link>
              {idea.business_id
                ? <Link href={`/dashboard/inventory?business=${idea.business_id}`}><Button size="sm">See the business stock</Button></Link>
                : <p className="self-center text-xs text-muted-foreground">When you press &quot;Start this business&quot; on the idea, this list becomes your stock list.</p>}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
