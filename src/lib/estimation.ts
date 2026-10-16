import { chartValues, chartVariableOptions, type ChartVariable } from "@/lib/chart-variables";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { predictObservations, prepareObservations, type ObservationSeries, type PreparedSeries } from "@/lib/estimation-observations";
import { minimizePowell, type ParameterBound, type PowellOptions, type PowellResult } from "@/lib/powell";
import { listSimulationParameters, simulate, type SimulationResult, type SimulationSettings } from "@/lib/simulation";

export type EstimationSnapshot = { nodes: GraphNode[]; edges: GraphEdge[]; revision: number; settings: SimulationSettings };
export type EstimationSetup = { series: ObservationSeries[]; parameters: ParameterBound[]; options: PowellOptions };
export type EstimationInput = { snapshot: EstimationSnapshot; setup: EstimationSetup };
export type SeriesComparison = {
  id: string; target: ChartVariable; measurement: ObservationSeries["measurement"]; units: string;
  times: number[]; baseline: number[]; fitted?: number[];
  observations: Array<{ time: number; end?: number; value: number; baseline: number; fitted?: number }>;
  baselineRmse: number; fittedRmse?: number; weight: number; scale: number;
};
export type EstimationResult = {
  snapshot: EstimationSnapshot; setupKey: string; occurredAt: string; elapsedMs: number;
  baselineError: number; fittedError?: number; comparisons: SeriesComparison[];
  parameters: Array<ParameterBound & { label: string; original: number; estimated: number }>;
  status: "preview" | PowellResult["status"]; evaluations: number; invalidEvaluations: number;
};
export const setupKey = (setup: EstimationSetup) => JSON.stringify(setup);
/** Postgres JSON objects may arrive with a different key order. */
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)])) : value;
export const snapshotKey = (snapshot: EstimationSnapshot) => JSON.stringify(canonical({ revision: snapshot.revision, settings: snapshot.settings, nodes: [...snapshot.nodes].sort((a, b) => a.id.localeCompare(b.id)), edges: [...snapshot.edges].sort((a, b) => a.id.localeCompare(b.id)) }));
export function isEstimationStale(result: EstimationResult, snapshot: EstimationSnapshot, setup: EstimationSetup) {
  return snapshotKey(result.snapshot) !== snapshotKey(snapshot) || result.setupKey !== setupKey(setup);
}

function evaluate(run: SimulationResult, prepared: PreparedSeries[]) {
  if (run.errors.length) throw new Error(run.errors[0]);
  if (run.mode !== "sfd") throw new Error("Parameter estimation needs a numeric stock-and-flow model.");
  const predictions = prepared.map(s => predictObservations(run, s));
  const error = prepared.reduce((sum, s, i) => sum + s.weight * predictions[i].reduce((total, v, j) => total + ((v - s.observations[j].value) / s.scale) ** 2, 0) / s.observations.length, 0);
  if (!Number.isFinite(error)) throw new Error("The fitting error became non-finite. Check the data and scales.");
  return { error, predictions };
}

export function runEstimation(input: EstimationInput, preview = false, progress?: (value: PowellResult) => void): EstimationResult {
  const started = Date.now();
  const { snapshot, setup } = input;
  const { nodes, edges, settings } = snapshot;
  if (settings.savePer !== settings.timeStep) throw new Error("Save every integration step before estimating parameters.");
  const { prepared, errors } = prepareObservations(setup.series, chartVariableOptions(nodes, edges), settings);
  if (errors.length) throw new Error(errors[0].message);
  const candidates = listSimulationParameters(nodes, edges).parameters;
  if (!preview && setup.parameters.some(p => !candidates.some(c => c.id === p.id))) throw new Error("A selected parameter is no longer a numeric constant.");
  const run = (overrides: Record<string, number> = {}) => simulate(nodes, edges, settings, { parameterOverrides: overrides }, { requireArrows: true });
  const baselineRun = run(), baseline = evaluate(baselineRun, prepared);
  let bestRun = baselineRun, bestPredictions = baseline.predictions, invalidEvaluations = 0;
  let optimiser: PowellResult | undefined;
  if (!preview) {
    let bestError = Infinity;
    optimiser = minimizePowell(values => {
      try {
        const candidate = run(Object.fromEntries(setup.parameters.map((p, i) => [p.id, values[i]])));
        const fit = evaluate(candidate, prepared);
        if (fit.error < bestError) { bestError = fit.error; bestRun = candidate; bestPredictions = fit.predictions; }
        return fit.error;
      } catch { invalidEvaluations++; return Infinity; }
    }, setup.parameters, setup.options, progress);
    if (optimiser.status === "failed") throw new Error("No valid parameter candidate could be simulated. Adjust the starting values or bounds.");
  }
  const rmse = (predictions: number[], s: PreparedSeries) => {
    const differences = predictions.map((v, i) => v - s.observations[i].value);
    const magnitude = differences.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    return magnitude === 0 ? 0 : magnitude * Math.sqrt(differences.reduce((sum, v) => sum + (v / magnitude) ** 2, 0) / differences.length);
  };
  return {
    snapshot, setupKey: setupKey(setup), occurredAt: new Date().toISOString(), elapsedMs: Date.now() - started,
    baselineError: baseline.error, ...(optimiser ? { fittedError: optimiser.error } : {}),
    status: optimiser?.status ?? "preview", evaluations: optimiser?.evaluations ?? 0, invalidEvaluations,
    parameters: optimiser ? setup.parameters.map((p, i) => ({ ...p, label: candidates.find(c => c.id === p.id)!.label, original: candidates.find(c => c.id === p.id)!.value, estimated: optimiser.values[i] })) : [],
    comparisons: prepared.map((s, i) => ({
      id: s.source.id, target: s.target, measurement: s.source.measurement, units: s.source.units,
      times: baselineRun.points.map(p => p.time), baseline: chartValues(baselineRun, s.target)!,
      ...(optimiser ? { fitted: chartValues(bestRun, s.target)! } : {}),
      observations: s.observations.map((o, j) => ({ time: o.time, ...(o.end !== undefined ? { end: o.end } : {}), value: o.value, baseline: baseline.predictions[i][j], ...(optimiser ? { fitted: bestPredictions[i][j] } : {}) })),
      baselineRmse: rmse(baseline.predictions[i], s), ...(optimiser ? { fittedRmse: rmse(bestPredictions[i], s) } : {}), weight: s.weight, scale: s.scale,
    })),
  };
}

export function comparisonCsv(result: EstimationResult) {
  const quote = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  return [["Target", "Measurement", "Units", "Time", "End", "Observed", "Baseline", "Fitted", "Residual"], ...result.comparisons.flatMap(c => c.observations.map(o => [c.target.label, c.measurement, c.units, o.time, o.end, o.value, o.baseline, o.fitted, o.fitted === undefined ? undefined : o.fitted - o.value]))].map(row => row.map(quote).join(",")).join("\r\n");
}
