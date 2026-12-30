// Money & Finance calculators. Plain arithmetic only: the same inputs always give
// the same answer, and every number can be checked by hand. The AI may explain
// these results but never makes them up.

import { z } from "zod";

export const SCENARIOS = ["pessimistic", "realistic", "optimistic"] as const;
export type Scenario = (typeof SCENARIOS)[number];

export const SCENARIO_LABEL: Record<Scenario, string> = {
  pessimistic: "Bad case",
  realistic: "Normal case",
  optimistic: "Good case",
};

/** How each case changes the inputs. Shown to the user so nothing is hidden. */
export const SCENARIO_RULES: Record<Scenario, { sales: number; costs: number; growth: number; note: string }> = {
  pessimistic: { sales: 0.7, costs: 1.1, growth: 0.5, note: "30% fewer sales, 10% higher costs, half the growth" },
  realistic: { sales: 1, costs: 1, growth: 1, note: "Your numbers as entered" },
  optimistic: { sales: 1.2, costs: 0.95, growth: 1, note: "20% more sales, 5% lower costs" },
};

const amount = (max = 1e13) => z.coerce.number().finite().min(0).max(max);

export const forecastInputSchema = z.object({
  months: z.coerce.number().int().min(1).max(36),
  startingCash: amount(),
  startupCost: amount(),
  monthlySales: amount(),
  salesGrowthPct: z.coerce.number().finite().min(-50).max(100),
  monthlyFixedCosts: amount(),
  variableCostPct: z.coerce.number().finite().min(0).max(100),
});
export type ForecastInput = z.output<typeof forecastInputSchema>;

export const EMPTY_INPUT: ForecastInput = {
  months: 12, startingCash: 0, startupCost: 0, monthlySales: 0, salesGrowthPct: 0, monthlyFixedCosts: 0, variableCostPct: 0,
};

export type ForecastMonth = { month: number; sales: number; costs: number; profit: number; cash: number };
export type ForecastResult = {
  scenario: Scenario;
  rows: ForecastMonth[];
  totalSales: number;
  totalCosts: number;
  totalProfit: number;
  averageMonthlyProfit: number;
  endCash: number;
  lowestCash: number;
  lowestCashMonth: number;
  /** First month the cash goes below 0 (0 = already short at the start), or null. */
  cashRunsOutMonth: number | null;
  /** First month the profits have paid back the startup cost, or null. */
  paybackMonth: number | null;
  /** Sales needed each month to cover all costs, or null when costs eat every franc of sales. */
  breakEvenSales: number | null;
};

/** Money rounded to 2 decimals, like NUMERIC(15,2). */
export const roundMoney = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function runForecast(input: ForecastInput, scenario: Scenario): ForecastResult {
  const r = SCENARIO_RULES[scenario];
  const fixed = input.monthlyFixedCosts * r.costs;
  const variable = (input.variableCostPct / 100) * r.costs;
  const growth = (input.salesGrowthPct / 100) * (input.salesGrowthPct > 0 ? r.growth : 1);
  const startCash = input.startingCash - input.startupCost;

  const rows: ForecastMonth[] = [];
  let cash = startCash;
  let cumulativeProfit = 0;
  let lowestCash = startCash;
  let lowestCashMonth = 0;
  let cashRunsOutMonth: number | null = startCash < 0 ? 0 : null;
  let paybackMonth: number | null = null;

  for (let m = 1; m <= input.months; m++) {
    const sales = input.monthlySales * r.sales * Math.pow(1 + growth, m - 1);
    const costs = fixed + sales * Math.min(variable, 1);
    const profit = sales - costs;
    cash += profit;
    cumulativeProfit += profit;
    if (cash < lowestCash) { lowestCash = cash; lowestCashMonth = m; }
    if (cashRunsOutMonth === null && cash < 0) cashRunsOutMonth = m;
    if (paybackMonth === null && input.startupCost > 0 && cumulativeProfit >= input.startupCost) paybackMonth = m;
    rows.push({ month: m, sales: roundMoney(sales), costs: roundMoney(costs), profit: roundMoney(profit), cash: roundMoney(cash) });
  }

  const totalSales = rows.reduce((s, x) => s + x.sales, 0);
  const totalCosts = rows.reduce((s, x) => s + x.costs, 0);
  const totalProfit = totalSales - totalCosts;
  return {
    scenario, rows,
    totalSales: roundMoney(totalSales),
    totalCosts: roundMoney(totalCosts),
    totalProfit: roundMoney(totalProfit),
    averageMonthlyProfit: roundMoney(totalProfit / input.months),
    endCash: roundMoney(cash),
    lowestCash: roundMoney(lowestCash),
    lowestCashMonth,
    cashRunsOutMonth,
    paybackMonth,
    breakEvenSales: variable >= 1 ? (fixed > 0 ? null : 0) : roundMoney(fixed / (1 - variable)),
  };
}

export function runAllScenarios(input: ForecastInput): Record<Scenario, ForecastResult> {
  return {
    pessimistic: runForecast(input, "pessimistic"),
    realistic: runForecast(input, "realistic"),
    optimistic: runForecast(input, "optimistic"),
  };
}

/** The short version of a result, saved with a forecast. */
export function resultSummary(r: ForecastResult) {
  const { rows: _rows, ...rest } = r;
  void _rows;
  return rest;
}

// ------------------------------------------------------------------
// Break-even: how many items must I sell each month?
// ------------------------------------------------------------------
export const breakEvenSchema = z.object({
  monthlyFixedCosts: amount(),
  pricePerItem: amount(),
  costPerItem: amount(),
});
export type BreakEvenInput = z.output<typeof breakEvenSchema>;

export type BreakEvenResult =
  | { ok: true; marginPerItem: number; itemsPerMonth: number; itemsPerDay: number; salesPerMonth: number }
  | { ok: false; reason: string };

export function breakEven(i: BreakEvenInput): BreakEvenResult {
  const margin = i.pricePerItem - i.costPerItem;
  if (i.pricePerItem <= 0) return { ok: false, reason: "Enter the price you sell one item for." };
  if (margin <= 0) return { ok: false, reason: "Each item costs you as much as you sell it for, so more sales never cover your costs. Raise the price or lower the cost." };
  const items = i.monthlyFixedCosts === 0 ? 0 : Math.ceil(i.monthlyFixedCosts / margin);
  return {
    ok: true,
    marginPerItem: roundMoney(margin),
    itemsPerMonth: items,
    itemsPerDay: Math.ceil(items / 26), // about 26 working days a month
    salesPerMonth: roundMoney(items * i.pricePerItem),
  };
}
