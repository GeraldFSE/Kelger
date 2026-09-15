import type { GraphNode } from "@/lib/demo-model";
import type { SimulationResult, SimulationSeries, SimulationSettings, SimulationVariation } from "@/lib/simulation";

export const SIMULATION_VERSION = "euler-v2" as const;

/**
 * Labelled, comparable simulation runs. A run is one `SimulationResult` plus
 * the metadata the PRD asks for (what changed, model revision, timestamp) and
 * summary metrics that the overlay chart, the scoring rubric, and the
 * integrated guide can read without the full series.
 */

export type SimulationRunKind = "base" | "parameter" | "delay";

/** Metrics over the primary stock (the first stock in the model). All values are in the stock's units unless named `...Time`. */
export type SimulationSummaryMetrics = {
  initial: number;
  final: number;
  min: number;
  max: number;
  /** Time at which the stock first reached its maximum. */
  peakTime: number;
  /** Time at which the stock first reached its minimum. */
  minTime: number;
  netChange: number;
  /** Legacy metric: peak above the final sample, which is not necessarily settled. */
  overshoot: number;
  /** Optional explicit reference supplied by the caller, never inferred from an answer key. */
  target?: number;
  targetOvershoot?: number;
  /** Number of turning points (direction changes) in the stock trajectory. */
  turningPoints: number;
  /** 1 when the trajectory changes direction at least twice (rises, falls, rises again); 0 otherwise. */
  oscillating: 0 | 1;
};

export type SimulationRun = SimulationResult & {
  simulationVersion: typeof SIMULATION_VERSION;
  summaryStockId?: string;
  runId: string;
  kind: SimulationRunKind;
  /** The label of the changed parameter or delay; "Baseline" for the base run. */
  changedVariable: string;
  changedVariableId?: string;
  /** The parameter or delay value tested in this run; undefined for the base run. */
  value?: number;
  /** Human-readable overlay legend entry, e.g. "Delivery delay = 6". */
  variantLabel: string;
  modelRevision: number;
  occurredAt: string;
  summaryMetrics: SimulationSummaryMetrics;
  /** @deprecated kept for older callers; equals `value` on parameter runs. */
  parameterValue?: number;
  /** @deprecated kept for older callers; the legacy global delay of this run. */
  delay: number;
};

/** The PRD's `SimulationRunSummary`: what the integrated guide receives about a run. */
export type SimulationRunSummary = {
  simulationVersion: typeof SIMULATION_VERSION;
  settings: SimulationSettings;
  overshootReference: "final_sample";
  runId: string;
  kind: SimulationRunKind;
  changedVariable: string;
  value: number;
  modelRevision: number;
  occurredAt: string;
  /** The primary stock the metrics describe. */
  stock: string;
  summaryMetrics: SimulationSummaryMetrics;
  errors?: string[];
};

const EMPTY_METRICS: SimulationSummaryMetrics = { initial: 0, final: 0, min: 0, max: 0, peakTime: 0, minTime: 0, netChange: 0, overshoot: 0, turningPoints: 0, oscillating: 0 };

function round(value: number) {
  return Math.round(value * 1e6) / 1e6;
}

/** Summary metrics for one series over the run's time points. */
export function summarizeSeries(series: SimulationSeries | undefined, times: number[]): SimulationSummaryMetrics {
  if (!series || !series.values.length) return { ...EMPTY_METRICS };
  const values = series.values;
  const initial = values[0];
  const final = values[values.length - 1];
  let min = initial, max = initial, minIndex = 0, maxIndex = 0;
  values.forEach((value, index) => {
    if (value > max) { max = value; maxIndex = index; }
    if (value < min) { min = value; minIndex = index; }
  });
  // Direction changes with hysteresis: a reversal counts once the trajectory
  // moves back by more than 2% of its range, so a settling wobble is not an oscillation.
  const tolerance = Math.max(1e-9, (max - min) * 1e-6);
  const swing = Math.max(1e-9, (max - min) * 0.02);
  let direction = 0;
  let extreme = initial;
  let turningPoints = 0;
  for (let index = 1; index < values.length; index += 1) {
    const value = values[index];
    if (direction === 0) {
      if (Math.abs(value - extreme) > swing) { direction = value > extreme ? 1 : -1; extreme = value; }
      continue;
    }
    if ((direction === 1 && value >= extreme) || (direction === -1 && value <= extreme)) { extreme = value; continue; }
    if (Math.abs(extreme - value) > swing) { turningPoints += 1; direction = -direction; extreme = value; }
  }
  return {
    initial: round(initial),
    final: round(final),
    min: round(min),
    max: round(max),
    peakTime: round(times[maxIndex] ?? 0),
    minTime: round(times[minIndex] ?? 0),
    netChange: round(final - initial),
    overshoot: round(max > final + tolerance && maxIndex > 0 ? max - final : 0),
    turningPoints,
    oscillating: turningPoints >= 2 ? 1 : 0,
  };
}

/** Metrics for the primary stock of a result (the first stock series). */
export function summarizeSimulation(result: SimulationResult, stockId?: string): SimulationSummaryMetrics {
  const stocks = result.series.filter((series) => series.kind === "stock");
  const series = (stockId ? stocks.find((candidate) => candidate.id === stockId) : undefined) ?? stocks[0];
  return summarizeSeries(series, result.points.map((point) => point.time));
}

function createRunId() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export type CreateRunOptions = {
  modelRevision: number;
  /** For labels: the model's nodes so a changed variable is named by label. */
  nodes: GraphNode[];
  occurredAt?: string;
  runId?: string;
  stockId?: string;
  targetValue?: number;
};

/** Wraps a result in run metadata, naming the variation by the label of the changed element. */
export function createSimulationRun(result: SimulationResult, variation: SimulationVariation, options: CreateRunOptions): SimulationRun {
  const labelOf = (id?: string) => options.nodes.find((node) => node.id === id)?.label.trim() || id || "";
  const globalDelay = typeof variation.globalDelay === "number" && Number.isFinite(variation.globalDelay) ? variation.globalDelay : 0;
  let kind: SimulationRunKind = "base";
  let changedVariable = "Baseline";
  let changedVariableId: string | undefined;
  let value: number | undefined;
  if (variation.delayId !== undefined || variation.delayValue !== undefined) {
    kind = "delay"; changedVariable = labelOf(variation.delayId) || "Delay"; changedVariableId = variation.delayId; value = variation.delayValue;
  } else if (variation.parameterId !== undefined || variation.parameterValue !== undefined) {
    kind = "parameter"; changedVariable = labelOf(variation.parameterId) || "Parameter"; changedVariableId = variation.parameterId; value = variation.parameterValue;
  } else if (globalDelay > 0) {
    kind = "delay"; changedVariable = "Delivery delay"; value = globalDelay;
  }
  const variantLabel = kind === "base" ? "Baseline" : `${changedVariable} = ${value ?? "?"}`;
  const stock = result.series.find((series) => series.kind === "stock" && series.id === options.stockId)
    ?? result.series.find((series) => series.kind === "stock");
  const summaryMetrics = summarizeSimulation(result, stock?.id);
  if (stock && options.targetValue !== undefined && Number.isFinite(options.targetValue)) {
    summaryMetrics.target = options.targetValue;
    summaryMetrics.targetOvershoot = round(Math.max(0, summaryMetrics.max - options.targetValue));
  }
  return {
    ...result,
    simulationVersion: SIMULATION_VERSION,
    ...(stock ? { summaryStockId: stock.id } : {}),
    runId: options.runId ?? createRunId(),
    kind,
    changedVariable,
    ...(changedVariableId ? { changedVariableId } : {}),
    ...(value !== undefined ? { value } : {}),
    variantLabel,
    modelRevision: options.modelRevision,
    occurredAt: options.occurredAt ?? new Date().toISOString(),
    summaryMetrics,
    ...(kind === "parameter" ? { parameterValue: value } : {}),
    delay: globalDelay,
  };
}

/** The bounded, answer-key-free summary sent to the integrated guide. */
export function toSimulationRunSummary(run: SimulationRun): SimulationRunSummary {
  const stock = run.series.find((series) => series.kind === "stock" && series.id === run.summaryStockId)
    ?? run.series.find((series) => series.kind === "stock");
  return {
    simulationVersion: run.simulationVersion,
    settings: run.settings,
    overshootReference: "final_sample",
    runId: run.runId,
    kind: run.kind,
    changedVariable: run.changedVariable,
    value: run.value ?? 0,
    modelRevision: run.modelRevision,
    occurredAt: run.occurredAt,
    stock: stock?.label ?? "",
    summaryMetrics: run.summaryMetrics,
    ...(run.errors.length ? { errors: run.errors.slice(0, 3) } : {}),
  };
}

/** A comparison may change one input, but must retain the baseline model and time controls. */
export function canCompareSimulationRun(run: SimulationRun, modelRevision: number, settings: SimulationSettings) {
  return !run.errors.length && run.modelRevision === modelRevision
    && run.simulationVersion === SIMULATION_VERSION
    && run.settings.initialTime === settings.initialTime && run.settings.finalTime === settings.finalTime
    && run.settings.timeStep === settings.timeStep && run.settings.savePer === settings.savePer
    && run.settings.timeUnit === settings.timeUnit
    && (run.settings.allowNegativeStocks !== false) === (settings.allowNegativeStocks !== false);
}

/** Explicit local export; no model equations, transcripts, or account identity. */
export function createSimulationRunExport(runs: SimulationRun[]) {
  return { schemaVersion: 1, simulationVersion: SIMULATION_VERSION, runs: runs.slice(-6).map((run) => ({
    ...toSimulationRunSummary(run), points: run.points.map((point) => ({ time: point.time })), series: run.series,
  })) };
}
