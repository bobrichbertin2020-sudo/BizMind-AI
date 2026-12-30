// Read-only views of one section version. Pure components (no client JS).

import { AlertTriangle, CheckCircle2, Lightbulb, ShieldAlert, Target, TrendingUp, XCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";
import {
  financeTotals, parseStoredContent,
  type MarketContent, type PlanContent, type ReportContent, type FinanceContent, type InventoryContent,
} from "@/lib/idea-sections";
import type { IdeaFinancialLine, IdeaInventoryLine, IdeaSectionType, Json } from "@/types/database";

function Block({ title, icon: Icon, children }: { title: string; icon?: React.ElementType; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">{Icon && <Icon className="h-4 w-4 text-brand-600" />}{title}</CardTitle>
      </CardHeader>
      <CardContent className="text-sm leading-relaxed">{children}</CardContent>
    </Card>
  );
}

function List({ items, ordered }: { items: string[]; ordered?: boolean }) {
  if (!items.length) return <p className="text-muted-foreground">—</p>;
  const Tag = ordered ? "ol" : "ul";
  return <Tag className={`${ordered ? "list-decimal" : "list-disc"} pl-5 space-y-1.5`}>{items.map((x, i) => <li key={i}>{x}</li>)}</Tag>;
}

const Para = ({ text }: { text: string }) =>
  text ? <p className="whitespace-pre-wrap">{text}</p> : <p className="text-muted-foreground">—</p>;

function MarketView({ c }: { c: MarketContent }) {
  return (
    <div className="space-y-4">
      <Block title="Summary" icon={Lightbulb}><Para text={c.summary} /></Block>
      <div className="grid md:grid-cols-2 gap-4">
        <Block title="Who will buy" icon={Target}>
          {c.customer_segments.length ? (
            <ul className="space-y-2">{c.customer_segments.map((s, i) => <li key={i}><b>{s.name}</b> — {s.description}</li>)}</ul>
          ) : <p className="text-muted-foreground">—</p>}
        </Block>
        <Block title="Demand" icon={TrendingUp}><Para text={c.demand} /></Block>
        <Block title="Competition">
          {c.competition.length ? (
            <ul className="space-y-2">{c.competition.map((s, i) => <li key={i}><b>{s.name}</b> — {s.notes}</li>)}</ul>
          ) : <p className="text-muted-foreground">—</p>}
        </Block>
        <Block title="Prices in the market"><Para text={c.pricing} /></Block>
        <Block title="Location"><Para text={c.location_notes} /></Block>
        <Block title="Opportunities" icon={CheckCircle2}><List items={c.opportunities} /></Block>
        <Block title="Threats" icon={AlertTriangle}><List items={c.threats} /></Block>
      </div>
    </div>
  );
}

export function PlanView({ c }: { c: PlanContent }) {
  return (
    <div className="space-y-4">
      <Block title="Executive summary" icon={Lightbulb}><Para text={c.executive_summary} /></Block>
      <div className="grid md:grid-cols-2 gap-4">
        <Block title="The problem"><Para text={c.problem} /></Block>
        <Block title="The solution"><Para text={c.solution} /></Block>
        <Block title="Why customers will choose you"><Para text={c.value_proposition} /></Block>
        <Block title="Team"><Para text={c.team} /></Block>
        <Block title="Marketing"><List items={c.marketing} /></Block>
        <Block title="Daily operations"><List items={c.operations} /></Block>
        <Block title="Registration & legal (Rwanda)" icon={ShieldAlert}><List items={c.legal_steps} ordered /></Block>
        <Block title="Milestones">
          {c.milestones.length ? (
            <ol className="space-y-2">{c.milestones.map((m, i) => <li key={i}>{m.when ? <><b>{m.when}</b> — </> : null}{m.what}</li>)}</ol>
          ) : <p className="text-muted-foreground">—</p>}
        </Block>
      </div>
    </div>
  );
}

function MoneyTable({ title, lines }: { title: string; lines: IdeaFinancialLine[] }) {
  const total = lines.reduce((s, l) => s + Number(l.amount), 0);
  return (
    <Block title={title}>
      {lines.length ? (
        <table className="w-full">
          <tbody>
            {lines.map((l) => (
              <tr key={l.id} className="border-b last:border-0">
                <td className="py-1.5 pr-2">{l.label}{l.note && <span className="block text-xs text-muted-foreground">{l.note}</span>}</td>
                <td className="py-1.5 text-right tabular-nums whitespace-nowrap">{formatCurrency(Number(l.amount))}</td>
              </tr>
            ))}
            <tr className="font-semibold"><td className="pt-2">Total</td><td className="pt-2 text-right tabular-nums">{formatCurrency(total)}</td></tr>
          </tbody>
        </table>
      ) : <p className="text-muted-foreground">—</p>}
    </Block>
  );
}

function FinanceView({ c, lines }: { c: FinanceContent; lines: IdeaFinancialLine[] }) {
  const t = financeTotals(lines);
  const stats = [
    { label: "Startup cost", value: formatCurrency(t.startup) },
    { label: "Monthly revenue", value: formatCurrency(t.monthlyRevenue) },
    { label: "Monthly costs", value: formatCurrency(t.monthlyCosts) },
    { label: "Monthly profit", value: formatCurrency(t.monthlyProfit), tone: t.monthlyProfit < 0 ? "text-destructive" : "text-green-700" },
    { label: "Break-even", value: t.breakEvenMonths ? `~${t.breakEvenMonths} months` : "Not at these numbers" },
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {stats.map((s) => (
          <Card key={s.label}><CardContent className="p-3">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className={`text-lg font-bold mt-0.5 ${s.tone ?? ""}`}>{s.value}</p>
          </CardContent></Card>
        ))}
      </div>
      <div className="grid md:grid-cols-3 gap-4">
        <MoneyTable title="Startup costs (one time)" lines={lines.filter((l) => l.kind === "startup")} />
        <MoneyTable title="Monthly costs" lines={lines.filter((l) => l.kind === "monthly_cost")} />
        <MoneyTable title="Monthly revenue" lines={lines.filter((l) => l.kind === "revenue")} />
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        <Block title="Assumptions"><List items={c.assumptions} /></Block>
        <Block title="Notes"><Para text={c.notes} /></Block>
      </div>
    </div>
  );
}

function InventoryView({ c, lines }: { c: InventoryContent; lines: IdeaInventoryLine[] }) {
  const total = lines.reduce((s, l) => s + Number(l.quantity) * Number(l.unit_cost), 0);
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground border-b">
              <tr>
                <th className="text-left p-3">Item</th><th className="text-left p-3">Type</th>
                <th className="text-right p-3">Qty</th><th className="text-right p-3">Unit price</th>
                <th className="text-right p-3">Total</th><th className="text-left p-3">Where to buy</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id} className="border-b last:border-0">
                  <td className="p-3 font-medium">{l.name}</td>
                  <td className="p-3 capitalize text-muted-foreground">{l.category}</td>
                  <td className="p-3 text-right tabular-nums whitespace-nowrap">{Number(l.quantity).toLocaleString()} {l.unit}</td>
                  <td className="p-3 text-right tabular-nums whitespace-nowrap">{formatCurrency(Number(l.unit_cost))}</td>
                  <td className="p-3 text-right tabular-nums whitespace-nowrap">{formatCurrency(Number(l.quantity) * Number(l.unit_cost))}</td>
                  <td className="p-3 text-muted-foreground">{l.supplier_hint}</td>
                </tr>
              ))}
              {!lines.length && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">No items</td></tr>}
            </tbody>
            {lines.length > 0 && (
              <tfoot><tr className="font-semibold"><td className="p-3" colSpan={4}>Total starter inventory</td>
                <td className="p-3 text-right tabular-nums">{formatCurrency(total)}</td><td /></tr></tfoot>
            )}
          </table>
        </CardContent>
      </Card>
      {c.notes && <Block title="Notes"><Para text={c.notes} /></Block>}
    </div>
  );
}

const VERDICT = {
  go: { label: "Go for it", variant: "success" as const, icon: CheckCircle2 },
  caution: { label: "Possible, with care", variant: "warning" as const, icon: AlertTriangle },
  rethink: { label: "Rethink this idea", variant: "destructive" as const, icon: XCircle },
};

function ReportView({ c }: { c: ReportContent }) {
  const v = VERDICT[c.verdict];
  return (
    <div className="space-y-4">
      <Card className="border-brand-200">
        <CardContent className="p-5 flex flex-wrap items-center gap-4">
          <div className="text-center">
            <p className="text-4xl font-bold tabular-nums">{c.score}<span className="text-lg text-muted-foreground">/10</span></p>
            <p className="text-xs text-muted-foreground">Feasibility score</p>
          </div>
          <div className="flex-1 min-w-[220px] space-y-2">
            <Badge variant={v.variant} className="gap-1"><v.icon className="h-3.5 w-3.5" />{v.label}</Badge>
            <Para text={c.summary} />
          </div>
        </CardContent>
      </Card>
      <div className="grid md:grid-cols-2 gap-4">
        <Block title="Strengths" icon={CheckCircle2}><List items={c.strengths} /></Block>
        <Block title="Weaknesses" icon={AlertTriangle}><List items={c.weaknesses} /></Block>
        <Block title="Key numbers"><List items={c.key_numbers} /></Block>
        <Block title="What to do next" icon={Lightbulb}><List items={c.recommendations} ordered /></Block>
      </div>
    </div>
  );
}

export function SectionContent({ type, content, financeLines, inventoryLines }: {
  type: IdeaSectionType;
  content: Json;
  financeLines: IdeaFinancialLine[];
  inventoryLines: IdeaInventoryLine[];
}) {
  switch (type) {
    case "market": return <MarketView c={parseStoredContent("market", content)} />;
    case "plan": return <PlanView c={parseStoredContent("plan", content)} />;
    case "finance": return <FinanceView c={parseStoredContent("finance", content)} lines={financeLines} />;
    case "inventory": return <InventoryView c={parseStoredContent("inventory", content)} lines={inventoryLines} />;
    case "report": return <ReportView c={parseStoredContent("report", content)} />;
  }
}
