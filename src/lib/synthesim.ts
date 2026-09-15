import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { listSimulationParameters, normalizeIdentifier, simulate, type SimulationSettings } from "@/lib/simulation";

/**
 * "Simulate on each slider change" (Vensim's SyntheSim): every constant gets
 * a slider and every computed element shows its trajectory over the project's
 * time bounds; moving a slider re-runs the model with all slider values as
 * parameter overrides. Sliders never write to the model.
 */

export type SliderRange = { min: number; max: number; step: number };

/** Vensim-style default range around a constant's value: −2·|v| … 4·|v| (0 → ±10), 200 steps. */
export function sliderRange(value: number): SliderRange {
  const magnitude = Math.abs(value);
  const min = magnitude === 0 ? -10 : -2 * magnitude;
  const max = magnitude === 0 ? 10 : 4 * magnitude;
  const raw = (max - min) / 200;
  // Snap the step to 1, 2 or 5 × a power of ten so slider values read cleanly.
  const power = 10 ** Math.floor(Math.log10(raw));
  const mantissa = raw / power;
  const nice = mantissa <= 1 ? 1 : mantissa <= 2 ? 2 : mantissa <= 5 ? 5 : 10;
  return { min, max, step: Number((nice * power).toPrecision(6)) };
}

export type SynthesimResult = {
  /** Trajectory per element id (stocks, flow edges, flow nodes, computed variables); empty when the run failed. */
  series: Record<string, number[]>;
  times: number[];
  errors: string[];
};

/**
 * The constants that get sliders, seeded with their current values: only
 * "end" constants, with no causal arrow pointing into them, are inputs a
 * learner can vary.
 */
export function initialOverrides(nodes: GraphNode[], edges: GraphEdge[]): Record<string, number> {
  const informed = new Set(edges.filter((edge) => edge.kind !== "flow").map((edge) => edge.to));
  return Object.fromEntries(listSimulationParameters(nodes, edges).parameters.filter((parameter) => !informed.has(parameter.id)).map((parameter) => [parameter.id, parameter.value]));
}

/**
 * Keeps slider values for constants that still exist, drops sliders for
 * removed ones and adds sliders (at their current value) for constants that
 * appeared while the mode was on.
 */
export function reconcileOverrides(previous: Record<string, number>, nodes: GraphNode[], edges: GraphEdge[]): Record<string, number> {
  const current = initialOverrides(nodes, edges);
  return Object.fromEntries(Object.keys(current).map((id) => [id, previous[id] ?? current[id]]));
}

export function runSynthesim(nodes: GraphNode[], edges: GraphEdge[], settings: Partial<SimulationSettings>, overrides: Record<string, number>): SynthesimResult {
  const result = simulate(nodes, edges, settings, { parameterOverrides: overrides });
  if (result.errors.length || result.mode !== "sfd") return { series: {}, times: [], errors: result.errors.length ? result.errors : ["Add a stock and a flow before simulating."] };
  const series: Record<string, number[]> = {};
  for (const entry of result.series) series[entry.id] = entry.values;
  for (const node of nodes) {
    if (node.kind !== "variable" || overrides[node.id] !== undefined) continue;
    const key = normalizeIdentifier(node.id);
    const values = result.points.map((point) => point.values[key]);
    if (values.every((value) => typeof value === "number")) series[node.id] = values as number[];
  }
  return { series, times: result.points.map((point) => point.time), errors: [] };
}

/** Points for an axis-free sparkline: x spread evenly, y normalised to the series range (a flat series draws a mid line). */
export function sparklinePoints(values: number[], width: number, height: number, inset = 2): string {
  if (values.length < 2) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  return values.map((value, index) => {
    const x = inset + (index / (values.length - 1)) * (width - inset * 2);
    const y = span > 0 ? height - inset - ((value - min) / span) * (height - inset * 2) : height / 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
}
