import { chartValues, type ChartVariable } from "@/lib/chart-variables";
import type { SimulationResult } from "@/lib/simulation";

type Run = SimulationResult & { variantLabel: string; runId?: string };
export const CHART_COLORS = ["#2563eb", "#d97706", "#059669", "#9333ea", "#dc2626", "#0891b2", "#be185d", "#64748b"];
const DASHES = [undefined, "8 4", "2 4", "10 3 2 3"];
type ChartSeries = { id: string; label: string; units?: string; values: number[] };

/** Shared series selection and styling for the interactive chart and standalone graph exports. */
export function buildStockChartLines(runs: Run[], variables?: ChartVariable[]) {
  const chosen = variables ?? [...new Map(runs.flatMap((run) => run.series.filter((s) => s.kind === "stock")).map((s) => [s.id, { id: s.id, label: s.label, kind: "stock" as const, units: s.units }])).values()];
  return runs.flatMap((run, runIndex) => chosen.flatMap((variable, variableIndex) => {
    const values = chartValues(run, variable);
    if (!values) return [];
    const series: ChartSeries = { id: variable.id, label: variable.label, ...(variable.units ? { units: variable.units } : {}), values };
    return [{ series, run, key: `${run.runId ?? runIndex}:${variable.id}`, color: CHART_COLORS[variableIndex % CHART_COLORS.length], dash: DASHES[runIndex % DASHES.length] }];
  }));
}
