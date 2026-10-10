import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { normalizeIdentifier, type SimulationResult } from "@/lib/simulation";

/**
 * What the results graph can show: any stock, flow or variable on the diagram,
 * as in Vensim, where any variable can be graphed after a run. Stocks are
 * shown by default; hidden variables, loop markers and clouds are not values.
 */

export type ChartVariable = { id: string; label: string; kind: "stock" | "flow" | "variable"; units?: string };

const KIND_ORDER: Record<ChartVariable["kind"], number> = { stock: 0, flow: 1, variable: 2 };

export function chartVariableOptions(nodes: GraphNode[], edges: GraphEdge[]): ChartVariable[] {
  const options: ChartVariable[] = [];
  for (const node of nodes) {
    if ((node.kind !== "stock" && node.kind !== "variable" && node.kind !== "flow") || !node.label.trim()) continue;
    options.push({ id: node.id, label: node.label.trim(), kind: node.kind, ...(node.units ? { units: node.units } : {}) });
  }
  for (const edge of edges) {
    if (edge.kind !== "flow" || !edge.label?.trim()) continue;
    options.push({ id: edge.id, label: edge.label.trim(), kind: "flow", ...(edge.units ? { units: edge.units } : {}) });
  }
  return options.sort((left, right) => KIND_ORDER[left.kind] - KIND_ORDER[right.kind] || left.label.localeCompare(right.label, undefined, { sensitivity: "base" }));
}

/** The graph's default: every stock, which is what the results graph always showed. */
export function defaultChartSelection(options: ChartVariable[]) {
  return options.filter((option) => option.kind === "stock").map((option) => option.id);
}

/** One variable's values over a run: its series when the engine reports one, otherwise read from each saved point. */
export function chartValues(run: Pick<SimulationResult, "series" | "points">, variable: Pick<ChartVariable, "id" | "label">): number[] | null {
  const series = run.series.find((candidate) => candidate.id === variable.id);
  if (series) return series.values;
  const keys = [normalizeIdentifier(variable.id), normalizeIdentifier(variable.label)];
  const key = keys.find((candidate) => run.points.length > 0 && Number.isFinite(run.points[0].values[candidate]));
  return key ? run.points.map((point) => point.values[key]) : null;
}
