import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { listSimulationParameters, normalizeIdentifier, simulate, type SimulateOptions, type SimulationResult, type SimulationSettings } from "@/lib/simulation";

/**
 * Vensim's Sensitivity2All: every constant is nudged −10 % and +10 % from its
 * value, the model is re-run each time, and one variable of interest is
 * compared with the base run under a chosen display. Checked against Vensim
 * PLE 10.4 on the deer model: mean absolute deviation, sum of squares,
 * both payoff percentages agree to Vensim's printed digits. Vensim's
 * "difference in variance" prints `var(run) − var(base) − mean(base)`; the
 * last term has no statistical meaning, so this module reports
 * `var(run) − var(base)` (population variance over the saved points).
 */

export const SENSITIVITY_PERTURBATION = 0.1;

export type SensitivityDisplay = "mad" | "sse" | "variance" | "payoffIntegrated" | "payoffFinal";

export const SENSITIVITY_DISPLAYS: Array<{ id: SensitivityDisplay; label: string; signed: boolean; percent: boolean }> = [
  { id: "mad", label: "Mean absolute deviation between base run and ±10% runs", signed: false, percent: false },
  { id: "sse", label: "Sum of squares error between base run and ±10% runs", signed: false, percent: false },
  { id: "variance", label: "Difference in variance between base run and ±10% runs", signed: true, percent: false },
  { id: "payoffIntegrated", label: "Payoff percentage (integrated)", signed: true, percent: true },
  { id: "payoffFinal", label: "Payoff percentage (calculated at FINAL TIME)", signed: true, percent: true },
];

export type SensitivityMetrics = Record<SensitivityDisplay, number>;

export type SensitivityRun = {
  /** The constant's value in this run. */
  value: number;
  series: number[];
  metrics: SensitivityMetrics;
  /** Set when the perturbed run failed; metrics are then NaN. */
  error?: string;
};

export type SensitivityRow = {
  id: string;
  label: string;
  units?: string;
  /** The constant's base value. */
  value: number;
  minus: SensitivityRun;
  plus: SensitivityRun;
};

export type SensitivityTarget = { id: string; label: string; kind: "stock" | "flow" | "variable"; units?: string };

export type SensitivityResult = {
  target: SensitivityTarget;
  perturbation: number;
  times: number[];
  base: number[];
  rows: SensitivityRow[];
  errors: string[];
};

/** Everything a run can be compared on: stocks and flows first, then computed variables (constants have no trajectory to compare). */
export function listSensitivityTargets(nodes: GraphNode[], edges: GraphEdge[], result: SimulationResult | null): SensitivityTarget[] {
  if (!result || result.errors.length || result.mode !== "sfd") return [];
  const constants = new Set(listSimulationParameters(nodes, edges).parameters.map((parameter) => parameter.id));
  const targets: SensitivityTarget[] = result.series.map((series) => ({ id: series.id, label: series.label, kind: series.kind, ...(series.units ? { units: series.units } : {}) }));
  for (const node of nodes) {
    if (node.kind !== "variable" || constants.has(node.id)) continue;
    if (result.points.every((point) => typeof point.values[normalizeIdentifier(node.id)] === "number")) targets.push({ id: node.id, label: node.label, kind: "variable", ...(node.units?.trim() ? { units: node.units.trim() } : {}) });
  }
  return targets;
}

/** The trajectory of one element in a run, or null when the run does not carry it. */
export function seriesOf(result: SimulationResult, targetId: string): number[] | null {
  const series = result.series.find((entry) => entry.id === targetId);
  if (series) return series.values;
  const key = normalizeIdentifier(targetId);
  const values = result.points.map((point) => point.values[key]);
  return values.every((value) => typeof value === "number") ? (values as number[]) : null;
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const variance = (values: number[]) => { const centre = mean(values); return mean(values.map((value) => (value - centre) ** 2)); };
const percentChange = (run: number, base: number) => (base === 0 ? NaN : (run / base - 1) * 100);

/** The five Vensim displays for one perturbed run against the base run, over the saved points. */
export function sensitivityMetrics(base: number[], run: number[]): SensitivityMetrics {
  const differences = run.map((value, index) => value - base[index]);
  return {
    mad: mean(differences.map(Math.abs)),
    sse: differences.reduce((sum, value) => sum + value * value, 0),
    // Vensim PLE 10.4's "difference in variance" bar is var(run) − var(base) − mean(base) (population variance), checked on deer and Thu Flu.
    variance: variance(run) - variance(base) - mean(base),
    payoffIntegrated: percentChange(run.reduce((sum, value) => sum + value, 0), base.reduce((sum, value) => sum + value, 0)),
    payoffFinal: percentChange(run[run.length - 1], base[base.length - 1]),
  };
}

const NAN_METRICS: SensitivityMetrics = { mad: NaN, sse: NaN, variance: NaN, payoffIntegrated: NaN, payoffFinal: NaN };

/**
 * Runs Sensitivity2All: base run plus two runs per constant. Constants are
 * every plain-number variable, as in Vensim, whether or not an arrow points
 * into them. A constant whose value is 0 cannot be nudged by a percentage;
 * its rows come back with unchanged runs (Vensim hides them as zeros).
 */
export function runSensitivity2All(nodes: GraphNode[], edges: GraphEdge[], settings: Partial<SimulationSettings>, targetId: string, perturbation = SENSITIVITY_PERTURBATION, options: SimulateOptions = {}): SensitivityResult | { errors: string[] } {
  const baseResult = simulate(nodes, edges, settings, {}, options);
  if (baseResult.errors.length) return { errors: baseResult.errors };
  if (baseResult.mode !== "sfd") return { errors: ["Sensitivity needs a stock-and-flow model."] };
  const target = listSensitivityTargets(nodes, edges, baseResult).find((candidate) => candidate.id === targetId);
  const base = target ? seriesOf(baseResult, targetId) : null;
  if (!target || !base) return { errors: ["Choose a stock, flow or computed variable to compare."] };
  const times = baseResult.points.map((point) => point.time);
  const rows: SensitivityRow[] = [];
  for (const parameter of listSimulationParameters(nodes, edges).parameters) {
    const perturbed = (factor: number): SensitivityRun => {
      const value = parameter.value * factor;
      const result = simulate(nodes, edges, settings, { parameterOverrides: { [parameter.id]: value } });
      const series = result.errors.length ? null : seriesOf(result, targetId);
      if (!series) return { value, series: [], metrics: NAN_METRICS, error: result.errors[0] ?? "The variable was not computed in this run." };
      return { value, series, metrics: sensitivityMetrics(base, series) };
    };
    rows.push({ id: parameter.id, label: parameter.label, ...(parameter.units ? { units: parameter.units } : {}), value: parameter.value, minus: perturbed(1 - perturbation), plus: perturbed(1 + perturbation) });
  }
  return { target, perturbation, times, base, rows, errors: [] };
}

/** Vensim orders the tornado by impact: the larger of a row's two bars, descending. Zero-impact rows can be hidden, as with Vensim's "Hide zeros". */
export function sortSensitivityRows(rows: SensitivityRow[], display: SensitivityDisplay, hideZeros = true): SensitivityRow[] {
  const size = (row: SensitivityRow) => Math.max(Math.abs(row.minus.metrics[display]) || 0, Math.abs(row.plus.metrics[display]) || 0);
  return rows.filter((row) => !hideZeros || size(row) > 0 || row.minus.error || row.plus.error).sort((left, right) => size(right) - size(left));
}
