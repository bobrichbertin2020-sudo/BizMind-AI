"use client";

import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

// Colour-blind-safe series colours (checked palette slots 1-3), with their own dark-mode steps
const CHART_CSS = `
.fin-chart { --fin-1: #257de0; --fin-2: #f47230; --fin-3: #00b894; --fin-grid: #e5e5e5; --fin-text: #666666; }
.dark .fin-chart { --fin-1: #338ced; --fin-2: #e76624; --fin-3: #00a888; --fin-grid: #333333; --fin-text: #9c9c9c; }
.fin-chart .recharts-text { fill: var(--fin-text); }
`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;
const short = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
};
const rwf = (n: number) => `${Math.round(n).toLocaleString("en-US")} RWF`;

function ChartTooltip({ active, payload, label, title }: {
  active?: boolean; label?: string | number; title: (l: string | number) => string;
  payload?: { name?: string; value?: number; color?: string }[];
}) {
  if (!active || !payload?.length || label === undefined) return null;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="mb-1 font-medium">{title(label)}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: p.color }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto pl-3 font-medium tabular-nums">{rwf(Number(p.value ?? 0))}</span>
        </p>
      ))}
    </div>
  );
}

/** Money in and money out per month (bars), with a table view for screen readers and checking. */
export function MonthlyMoneyChart({ months }: { months: { month: string; income: number; expenses: number; profit: number }[] }) {
  return (
    <div className="fin-chart">
      <style>{CHART_CSS}</style>
      <div className="h-64 w-full" role="img" aria-label="Money in and money out per month for the last 12 months. The same numbers are in the table below.">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={months} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="20%">
            <CartesianGrid vertical={false} stroke="var(--fin-grid)" />
            <XAxis dataKey="month" tickFormatter={monthLabel} tickLine={false} axisLine={false} fontSize={11} interval="preserveStartEnd" minTickGap={8} />
            <YAxis tickFormatter={short} tickLine={false} axisLine={false} fontSize={11} width={44} />
            <Tooltip cursor={{ fill: "var(--fin-grid)", opacity: 0.4 }} content={<ChartTooltip title={(l) => monthLabel(String(l))} />} />
            <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="income" name="Money in" fill="var(--fin-1)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            <Bar dataKey="expenses" name="Money out" fill="var(--fin-2)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs text-muted-foreground">Show as a table</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-muted-foreground">
              <th className="py-1 font-medium">Month</th><th className="py-1 text-right font-medium">Money in</th>
              <th className="py-1 text-right font-medium">Money out</th><th className="py-1 text-right font-medium">Profit</th>
            </tr></thead>
            <tbody>
              {[...months].reverse().map((m) => (
                <tr key={m.month} className="border-t">
                  <td className="py-1">{monthLabel(m.month)}</td>
                  <td className="py-1 text-right tabular-nums">{rwf(m.income)}</td>
                  <td className="py-1 text-right tabular-nums">{rwf(m.expenses)}</td>
                  <td className={`py-1 text-right tabular-nums ${m.profit < 0 ? "text-destructive" : ""}`}>{rwf(m.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** Money you would have each month, in the bad, normal and good cases. */
export function CashForecastChart({ rows }: { rows: { month: number; bad: number; normal: number; good: number }[] }) {
  return (
    <div className="fin-chart">
      <style>{CHART_CSS}</style>
      <div className="h-60 w-full" role="img" aria-label="Money you would have at the end of each month in the bad, normal and good cases. The numbers are in the table below.">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--fin-grid)" />
            <XAxis dataKey="month" tickFormatter={(m) => `M${m}`} tickLine={false} axisLine={false} fontSize={11} minTickGap={8} />
            <YAxis tickFormatter={short} tickLine={false} axisLine={false} fontSize={11} width={44} />
            <ReferenceLine y={0} stroke="var(--fin-text)" strokeDasharray="4 4" />
            <Tooltip content={<ChartTooltip title={(l) => `End of month ${l}`} />} />
            <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
            <Line type="monotone" dataKey="bad" name="Bad case" stroke="var(--fin-2)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
            <Line type="monotone" dataKey="normal" name="Normal case" stroke="var(--fin-1)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
            <Line type="monotone" dataKey="good" name="Good case" stroke="var(--fin-3)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
