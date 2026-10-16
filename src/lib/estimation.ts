import { chartValues, chartVariableOptions, type ChartVariable } from "@/lib/chart-variables";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { predictObservations, prepareObservations, type ObservationSeries, type PreparedSeries } from "@/lib/estimation-observations";
import { minimizePowell, type ParameterBound, type PowellOptions, type PowellResult } from "@/lib/powell";
import { fitObservedTrend, regressionCurve, regressionTimeWeights, rootMeanSquaredGap, trendValue, REGRESSION_FIT_TARGET, type EstimationFitTarget, type ObservedTrend, type RegressionCurve } from "@/lib/estimation-regression";
import { listSimulationParameters, simulate, type SimulationResult, type SimulationSettings } from "@/lib/simulation";

/** Old reports remain inspectable, but must be recomputed before applying corrected numerics. */
export const ESTIMATION_ALGORITHM_VERSION = "ols-powell-v2";
export type EstimationSnapshot = { nodes: GraphNode[]; edges: GraphEdge[]; revision: number; settings: SimulationSettings };
export type EstimationSetup = { series: ObservationSeries[]; parameters: ParameterBound[]; options: PowellOptions; fitTarget?: EstimationFitTarget };
export type EstimationInput = { snapshot: EstimationSnapshot; setup: EstimationSetup };
export type SeriesComparison = {
  id: string; target: ChartVariable; measurement: ObservationSeries["measurement"]; units: string;
  times: number[]; baseline: number[]; fitted?: number[];
  observations: Array<{ time: number; end?: number; value: number; baseline: number; fitted?: number; trend?: number }>;
  trend?: RegressionCurve;
  baselineRmse: number; fittedRmse?: number; weight: number; scale: number;
};
export type EstimationResult = {
  algorithmVersion?: string;
  fitTarget?: EstimationFitTarget;
  snapshot: EstimationSnapshot; setupKey: string; occurredAt: string; elapsedMs: number;
  baselineError: number; fittedError?: number; comparisons: SeriesComparison[];
  parameters: Array<ParameterBound & { label: string; original: number; estimated: number }>;
  status: "preview" | PowellResult["status"]; evaluations: number; invalidEvaluations: number;
};
/** Postgres JSON objects may arrive with a different key order. */
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)])) : value;
export const setupKey = (setup: EstimationSetup) => JSON.stringify(canonical(setup));
export const snapshotKey = (snapshot: EstimationSnapshot) => JSON.stringify(canonical({ revision: snapshot.revision, settings: snapshot.settings, nodes: [...snapshot.nodes].sort((a, b) => a.id.localeCompare(b.id)), edges: [...snapshot.edges].sort((a, b) => a.id.localeCompare(b.id)) }));
export function isEstimationStale(result: EstimationResult, snapshot: EstimationSnapshot, setup: EstimationSetup) {
  if (result.algorithmVersion !== ESTIMATION_ALGORITHM_VERSION) return true;
  let fittedSetup = result.setupKey;
  try { fittedSetup = JSON.stringify(canonical(JSON.parse(fittedSetup))); } catch { /* Invalid/unsupported provenance remains stale. */ }
  return snapshotKey(result.snapshot) !== snapshotKey(snapshot) || fittedSetup !== setupKey(setup);
}

/** Shared by navigation validation and the worker so incomplete data cannot bypass either. */
export function prepareEstimationObservations(series: ObservationSeries[], targets: ChartVariable[], settings: SimulationSettings, fitTarget?: EstimationFitTarget) {
  const result = prepareObservations(series, targets, settings);
  const trends: Array<ObservedTrend | undefined> = result.prepared.map(series => {
    if (fitTarget !== REGRESSION_FIT_TARGET || result.errors.some(error => error.seriesId === series.source.id)) return undefined;
    try {
      if (series.source.measurement === "total" || series.source.measurement === "average") throw new Error("Regression needs values at individual times. Add a value-at-a-time series for this saved interval dataset.");
      return fitObservedTrend(series.observations);
    } catch (error) { result.errors.push({ seriesId: series.source.id, message: (error as Error).message }); return undefined; }
  });
  return { ...result, trends };
}

function evaluate(run: SimulationResult, prepared: PreparedSeries[], weights: Array<number[] | undefined>) {
  if (run.errors.length) throw new Error(run.errors[0]);
  if (run.mode !== "sfd") throw new Error("Parameter estimation needs a numeric stock-and-flow model.");
  const predictions = prepared.map(s => predictObservations(run, s));
  const rmses = prepared.map((series, index) => rootMeanSquaredGap(predictions[index], series.observations.map(observation => observation.value), weights[index]));
  const error = prepared.reduce((sum, series, index) => sum + series.weight * (rmses[index] / series.scale) ** 2, 0);
  if (!Number.isFinite(error)) throw new Error("The fitting error became non-finite. Check the data and scales.");
  return { error, predictions, rmses };
}

export function runEstimation(input: EstimationInput, preview = false, progress?: (value: PowellResult) => void): EstimationResult {
  const started = Date.now();
  const { snapshot, setup } = input;
  const { nodes, edges, settings } = snapshot;
  if (settings.savePer !== settings.timeStep) throw new Error("Save every integration step before estimating parameters.");
  if (setup.fitTarget !== undefined && setup.fitTarget !== "observations" && setup.fitTarget !== REGRESSION_FIT_TARGET) throw new Error("Unsupported estimation fitting method.");
  const { prepared, errors, trends } = prepareEstimationObservations(setup.series, chartVariableOptions(nodes, edges), settings, setup.fitTarget);
  if (errors.length) throw new Error(errors[0].message);
  const candidates = listSimulationParameters(nodes, edges).parameters;
  if (!preview && setup.parameters.some(p => !candidates.some(c => c.id === p.id))) throw new Error("A selected parameter is no longer a numeric constant.");
  const run = (overrides: Record<string, number> = {}) => simulate(nodes, edges, settings, { parameterOverrides: overrides }, { requireArrows: true });
  const baselineRun = run();
  const curves = trends.map(trend => trend ? regressionCurve(trend, baselineRun.points.map(point => point.time)) : undefined);
  const fittingSeries = prepared.map((series, index) => curves[index] ? { ...series, observations: curves[index]!.times.map((time, row) => ({ time, row, value: curves[index]!.values[row] })) } : series);
  const weights = curves.map(curve => curve ? regressionTimeWeights(curve.times) : undefined);
  const baseline = evaluate(baselineRun, fittingSeries, weights);
  let bestRun = baselineRun, invalidEvaluations = 0;
  let optimiser: PowellResult | undefined;
  if (!preview) {
    let bestError = Infinity;
    optimiser = minimizePowell(values => {
      try {
        const candidate = run(Object.fromEntries(setup.parameters.map((p, i) => [p.id, values[i]])));
        const fit = evaluate(candidate, fittingSeries, weights);
        if (fit.error < bestError) { bestError = fit.error; bestRun = candidate; }
        return fit.error;
      } catch { invalidEvaluations++; return Infinity; }
    }, setup.parameters, setup.options, progress);
    if (optimiser.status === "failed") throw new Error("No valid parameter candidate could be simulated. Adjust the starting values or bounds.");
  }
  const fitted = optimiser ? evaluate(bestRun, fittingSeries, weights) : undefined;
  const baselinePredictions = prepared.map(series => predictObservations(baselineRun, series));
  const fittedPredictions = optimiser ? prepared.map(series => predictObservations(bestRun, series)) : undefined;
  return {
    algorithmVersion: ESTIMATION_ALGORITHM_VERSION,
    ...(setup.fitTarget ? { fitTarget: setup.fitTarget } : {}),
    snapshot, setupKey: setupKey(setup), occurredAt: new Date().toISOString(), elapsedMs: Date.now() - started,
    baselineError: baseline.error, ...(optimiser ? { fittedError: optimiser.error } : {}),
    status: optimiser?.status ?? "preview", evaluations: optimiser?.evaluations ?? 0, invalidEvaluations,
    parameters: optimiser ? setup.parameters.map((p, i) => ({ ...p, label: candidates.find(c => c.id === p.id)!.label, original: candidates.find(c => c.id === p.id)!.value, estimated: optimiser.values[i] })) : [],
    comparisons: prepared.map((s, i) => ({
      id: s.source.id, target: s.target, measurement: s.source.measurement, units: s.source.units,
      times: baselineRun.points.map(p => p.time), baseline: chartValues(baselineRun, s.target)!,
      ...(optimiser ? { fitted: chartValues(bestRun, s.target)! } : {}),
      ...(curves[i] ? { trend: curves[i] } : {}),
      observations: s.observations.map((o, j) => ({ time: o.time, ...(o.end !== undefined ? { end: o.end } : {}), value: o.value, baseline: baselinePredictions[i][j], ...(fittedPredictions ? { fitted: fittedPredictions[i][j] } : {}), ...(trends[i] ? { trend: trendValue(trends[i]!, o.time) } : {}) })),
      baselineRmse: baseline.rmses[i], ...(fitted ? { fittedRmse: fitted.rmses[i] } : {}), weight: s.weight, scale: s.scale,
    })),
  };
}

export function comparisonCsv(result: EstimationResult) {
  const quote = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  return [["Target", "Measurement", "Units", "Time", "End", "Observed", "Baseline", "Fitted", "Residual"], ...result.comparisons.flatMap(c => c.observations.map(o => [c.target.label, c.measurement, c.units, o.time, o.end, o.value, o.baseline, o.fitted, o.fitted === undefined ? undefined : o.fitted - o.value]))].map(row => row.map(quote).join(",")).join("\r\n");
}
