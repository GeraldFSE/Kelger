import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { listSimulationParameters, normalizeIdentifier, simulate, type SimulateOptions, type SimulationSettings } from "@/lib/simulation";

/**
 * "Simulate on each slider change" (Vensim's SyntheSim): every constant gets
 * a slider and every computed element shows its trajectory over the project's
 * time bounds; moving a slider re-runs the model with all slider values as
 * parameter overrides. Sliders never write to the model.
 */

export type SliderRange = { min: number; max: number; step: number };

/**
 * Vensim's SyntheSim default range, checked against Vensim PLE 10.4: with
 * `m` the smallest power of ten that is at least |value| (never below 1), a
 * non-negative constant slides over −m … 2m and a negative one over −2m … m,
 * so 0.4 → −1 … 2, 25 → −100 … 200, 2000 → −10000 … 20000, −30 → −200 … 100
 * and 0 → −1 … 2. The step is m / 100, so the scale ends and zero sit on the
 * grid and values read cleanly while dragging.
 */
export function sliderRange(value: number): SliderRange {
  const magnitude = Math.abs(value);
  const decade = magnitude > 1 ? 10 ** Math.ceil(Math.log10(magnitude) - 1e-9) : 1;
  const step = Number((decade / 100).toPrecision(6));
  return value < 0 ? { min: -2 * decade, max: decade, step } : { min: -decade, max: 2 * decade, step };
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

export function runSynthesim(nodes: GraphNode[], edges: GraphEdge[], settings: Partial<SimulationSettings>, overrides: Record<string, number>, options: SimulateOptions = {}): SynthesimResult {
  const result = simulate(nodes, edges, settings, { parameterOverrides: overrides }, options);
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

/**
 * Keeps at most `maxPoints` samples of a long series for drawing: each bucket
 * contributes its lowest and highest value in time order, so peaks and dips
 * survive while a 25 000-step run costs no more to draw than a short one.
 */
export function downsampleSeries(values: number[], maxPoints: number): number[] {
  if (values.length <= maxPoints || maxPoints < 4) return values;
  const buckets = Math.floor(maxPoints / 2);
  const size = values.length / buckets;
  const kept: number[] = [];
  for (let bucket = 0; bucket < buckets; bucket += 1) {
    const start = Math.floor(bucket * size);
    const end = bucket === buckets - 1 ? values.length : Math.floor((bucket + 1) * size);
    let lowIndex = start, highIndex = start;
    for (let index = start; index < end; index += 1) {
      if (values[index] < values[lowIndex]) lowIndex = index;
      if (values[index] > values[highIndex]) highIndex = index;
    }
    if (lowIndex === highIndex) kept.push(values[lowIndex]);
    else if (lowIndex < highIndex) kept.push(values[lowIndex], values[highIndex]);
    else kept.push(values[highIndex], values[lowIndex]);
  }
  return kept;
}

/** Points for an axis-free sparkline: x spread evenly, y normalised to the series range (a flat series draws a mid line). */
export function sparklinePoints(values: number[], width: number, height: number, inset = 2): string {
  if (values.length < 2) return "";
  const drawn = downsampleSeries(values, Math.max(4, Math.round(width * 4)));
  let min = drawn[0], max = drawn[0];
  for (const value of drawn) { if (value < min) min = value; if (value > max) max = value; }
  const span = max - min;
  return drawn.map((value, index) => {
    const x = inset + (index / (drawn.length - 1)) * (width - inset * 2);
    const y = span > 0 ? height - inset - ((value - min) / span) * (height - inset * 2) : height / 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
}
