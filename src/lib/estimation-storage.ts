import { parseSessionFile } from "@/lib/session-file";
import { parseModelSettings, toSimulationSettings } from "@/lib/model-settings";
import type { EstimationResult, EstimationSnapshot } from "@/lib/estimation";
import type { ObservationSeries } from "@/lib/estimation-observations";
import { REGRESSION_FIT_TARGET, type EstimationFitTarget } from "@/lib/estimation-regression";

export type ParameterDraft = { id: string; start: string; min: string; max: string };
export type EstimationLastFit = Pick<EstimationResult, "parameters" | "status" | "occurredAt" | "fitTarget"> & { modelRevision: number; seriesId?: string };
export type EstimationSeries = ObservationSeries & {
  parameters: ParameterDraft[];
  snapshot?: EstimationSnapshot; result?: EstimationResult; lastFit?: EstimationLastFit;
};
export type EstimationDocument = {
  format: "kelger-estimation"; version: 2;
  series: EstimationSeries[];
  options: { maxEvaluations: string; parameterTolerance: string; errorTolerance: string; selectedSeriesId?: string; fitTarget?: typeof REGRESSION_FIT_TARGET };
  /** Old cloud fits without a recoverable series ID are retained but never displayed under another series. */
  legacyLastFit?: EstimationLastFit;
  legacyParameters?: ParameterDraft[];
  /** Device-only recovery metadata, never included in setup exports. */
  cloud?: { revision: number; pending: boolean; scope?: "shared"; base?: unknown };
};
export const emptyEstimation = (): EstimationDocument => ({ format: "kelger-estimation", version: 2, series: [], options: { maxEvaluations: "1500", parameterTolerance: "0.000001", errorTolerance: "0.00000001", fitTarget: REGRESSION_FIT_TARGET } });

export function observationData(series: ObservationSeries): ObservationSeries {
  const { id, targetId, measurement, units, weight, scale, rows } = series;
  return { id, targetId, measurement, units, weight, scale, rows };
}

/** Portable setup files contain inputs only; fitted values are saved in the workspace. */
export function serializeEstimationSetup(doc: EstimationDocument): string {
  return JSON.stringify({ format: doc.format, version: doc.version, series: doc.series.map(series => ({ ...observationData(series), parameters: series.parameters })), options: { ...doc.options, fitTarget: REGRESSION_FIT_TARGET } }, null, 2);
}

/** Imported parameters belong only to the newly appended series. Existing series are untouched. */
export function appendEstimationSetup(current: EstimationDocument, imported: EstimationDocument, createId: () => string): EstimationDocument {
  const rowCount = [...current.series, ...imported.series].reduce((total, series) => total + series.rows.length, 0);
  if (current.series.length + imported.series.length > 100 || rowCount > 10_000) throw new Error("Import would exceed 100 series or 10,000 observation rows. Remove some data first.");
  const ids = new Set(current.series.map(series => series.id));
  const added = imported.series.map(series => {
    const base = createId(); let id = base, suffix = 0;
    while (ids.has(id)) id = `${base}-${++suffix}`;
    ids.add(id);
    return { ...observationData(series), id, rows: series.rows.map(row => ({ ...row })), parameters: series.parameters.map(parameter => ({ ...parameter })) };
  });
  const selectedIndex = imported.series.findIndex(series => series.id === imported.options.selectedSeriesId);
  const selectedSeriesId = added[selectedIndex >= 0 ? selectedIndex : 0]?.id ?? current.options.selectedSeriesId;
  return { ...current, series: [...current.series, ...added], options: { ...imported.options, ...(selectedSeriesId ? { selectedSeriesId } : {}) } };
}
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const strings = (v: unknown, keys: string[]) => record(v) && keys.every(k => typeof v[k] === "string");

export function parseEstimationDocument(value: unknown, restoreReport = false): EstimationDocument {
  if (!record(value) || value.format !== "kelger-estimation" || ![1, 2].includes(Number(value.version)) || !Array.isArray(value.series) || value.series.length > 100 || !strings(value.options, ["maxEvaluations", "parameterTolerance", "errorTolerance"])) throw new Error("Choose a supported estimation JSON file.");
  if (value.version === 1) {
    if (!Array.isArray(value.parameters) || value.parameters.length > 30) throw new Error("Invalid legacy parameters.");
    const ids = value.series.filter(record).map(series => series.id);
    const resultOwner = record(value.result) && Array.isArray(value.result.comparisons) && value.result.comparisons.length === 1 && record(value.result.comparisons[0]) ? value.result.comparisons[0].id : undefined;
    const fitOwner = ids.includes(resultOwner) ? resultOwner : record(value.lastFit) && ids.includes(value.lastFit.seriesId) ? value.lastFit.seriesId : ids.length === 1 ? ids[0] : undefined;
    const parameterOwner = restoreReport && value.lastFit && fitOwner === undefined ? undefined : fitOwner ?? (record(value.options) && ids.includes(value.options.selectedSeriesId) ? value.options.selectedSeriesId : ids[0]);
    return parseEstimationDocument({ ...value, version: 2, series: value.series.map(series => record(series) ? { ...series,
      parameters: series.id === parameterOwner ? value.parameters : [],
      ...(restoreReport && series.id === fitOwner ? { snapshot: value.snapshot, result: value.result, lastFit: value.lastFit } : {}),
    } : series), ...(restoreReport && fitOwner === undefined ? { legacyLastFit: value.lastFit, ...(parameterOwner === undefined && value.parameters.length ? { legacyParameters: value.parameters } : {}) } : {}) }, restoreReport);
  }
  if (record(value.options) && value.options.selectedSeriesId !== undefined && typeof value.options.selectedSeriesId !== "string") throw new Error("The selected observation series is invalid.");
  if (record(value.options) && value.options.fitTarget !== undefined && value.options.fitTarget !== REGRESSION_FIT_TARGET) throw new Error("The estimation fitting method is unsupported.");
  const ids = new Set<string>(); let count = 0;
  const series: EstimationSeries[] = [];
  for (const s of value.series) {
    if (!strings(s, ["id", "targetId", "measurement", "units", "weight", "scale"]) || !record(s) || !["point", "rate", "total", "average"].includes(s.measurement as string) || ids.has(s.id as string) || !Array.isArray(s.rows) || !s.rows.every(r => strings(r, ["time", "end", "value"]))) throw new Error("The observation series are malformed.");
    ids.add(s.id as string); count += s.rows.length;
    if (!Array.isArray(s.parameters) || s.parameters.length > 30 || !s.parameters.every(parameter => strings(parameter, ["id", "start", "min", "max"])) || new Set(s.parameters.map(parameter => parameter.id)).size !== s.parameters.length) throw new Error("Use at most 30 unique parameters per series.");
    const snapshotSource = s.snapshot ?? (record(s.result) ? s.result.snapshot : undefined);
    const snapshot = restoreReport && snapshotSource !== undefined ? parseSnapshot(snapshotSource) : undefined;
    const result = snapshot ? parseReport(s.result, snapshot) : undefined;
    const scopedResult = result?.comparisons.length === 1 && result.comparisons[0].id === s.id && result.comparisons[0].target.id === s.targetId ? result : undefined;
    const lastFit = restoreReport ? parseLastFit(s.lastFit) : undefined;
    series.push({ ...observationData(s as unknown as ObservationSeries), parameters: s.parameters as ParameterDraft[], ...(snapshot && scopedResult ? { snapshot, result: scopedResult } : {}), ...(lastFit && (!lastFit.seriesId || lastFit.seriesId === s.id) ? { lastFit: { ...lastFit, seriesId: s.id as string } } : {}) });
  }
  if (count > 10_000) throw new Error("The estimation data is too large.");
  const legacyLastFit = restoreReport ? parseLastFit(value.legacyLastFit) : undefined;
  const legacyParameters = restoreReport && Array.isArray(value.legacyParameters) && value.legacyParameters.length <= 30 && value.legacyParameters.every(parameter => strings(parameter, ["id", "start", "min", "max"])) ? value.legacyParameters as ParameterDraft[] : undefined;
  const cloud = restoreReport && record(value.cloud) && Number.isInteger(value.cloud.revision) && Number(value.cloud.revision) >= 0 && typeof value.cloud.pending === "boolean" ? value.cloud as EstimationDocument["cloud"] : undefined;
  return { format: "kelger-estimation", version: 2, series, options: { ...value.options as EstimationDocument["options"], fitTarget: REGRESSION_FIT_TARGET }, ...(legacyLastFit ? { legacyLastFit } : {}), ...(legacyParameters?.length ? { legacyParameters } : {}), ...(cloud ? { cloud } : {}) };
}

function parseSnapshot(value: unknown): EstimationSnapshot {
  if (!record(value)) throw new Error("Invalid model snapshot.");
  const model = parseSessionFile(value), settings = parseModelSettings(value.settings);
  if (!model.ok || !settings || !Number.isInteger(value.revision) || Number(value.revision) < 0) throw new Error("The model snapshot is invalid.");
  return { nodes: model.value.nodes, edges: model.value.edges, settings: toSimulationSettings(settings), revision: Number(value.revision) };
}

export function estimationLastFit(series: EstimationSeries | undefined): EstimationLastFit | undefined {
  return series?.result?.parameters.length ? { seriesId: series.id, parameters: series.result.parameters, status: series.result.status, occurredAt: series.result.occurredAt, modelRevision: series.result.snapshot.revision, ...(series.result.fitTarget ? { fitTarget: series.result.fitTarget } : {}) } : series?.lastFit;
}

function parseLastFit(value: unknown): EstimationLastFit | undefined {
  if (!record(value) || !strings(value, ["status", "occurredAt"]) || !["converged", "limit", "insensitive", "failed"].includes(value.status as string) || !Number.isInteger(value.modelRevision) || Number(value.modelRevision) < 0 || !Array.isArray(value.parameters) || value.parameters.length > 30) return undefined;
  if (value.fitTarget !== undefined && ![REGRESSION_FIT_TARGET, "observations"].includes(value.fitTarget as EstimationFitTarget)) return undefined;
  if (!value.parameters.every(parameter => record(parameter) && strings(parameter, ["id", "label"]) && ["start", "min", "max", "estimated", "original"].every(field => typeof parameter[field] === "number" && Number.isFinite(parameter[field])))) return undefined;
  return value as EstimationLastFit;
}

function parseReport(raw: unknown, snapshot: EstimationSnapshot): EstimationResult | undefined {
  const numeric = (r: Record<string, unknown>, fields: string[]) => fields.every(k => typeof r[k] === "number" && Number.isFinite(r[k]));
  const numbers = (v: unknown, length?: number): v is number[] => Array.isArray(v) && v.length <= 50001 && (length === undefined || v.length === length) && v.every(n => typeof n === "number" && Number.isFinite(n));
  if (!record(raw) || !strings(raw, ["setupKey", "occurredAt", "status"]) || !["preview", "converged", "limit", "insensitive", "failed"].includes(raw.status as string) || !numeric(raw, ["elapsedMs", "baselineError", "evaluations", "invalidEvaluations"]) || (raw.fittedError !== undefined && !numeric(raw, ["fittedError"])) || !Array.isArray(raw.parameters) || raw.parameters.length > 30 || !Array.isArray(raw.comparisons) || raw.comparisons.length > 100) return undefined;
  if (raw.fitTarget !== undefined && ![REGRESSION_FIT_TARGET, "observations"].includes(raw.fitTarget as EstimationFitTarget)) return undefined;
  if (raw.algorithmVersion !== undefined && typeof raw.algorithmVersion !== "string") return undefined;
  if (!raw.parameters.every(p => record(p) && strings(p, ["id", "label"]) && numeric(p, ["start", "min", "max", "estimated", "original"]) && Number(p.min) < Number(p.max) && Number(p.estimated) >= Number(p.min) && Number(p.estimated) <= Number(p.max))) return undefined;
  if (!raw.comparisons.every(c => record(c) && strings(c, ["id", "measurement", "units"]) && record(c.target) && strings(c.target, ["id", "label", "kind"]) && numeric(c, ["baselineRmse", "weight", "scale"]) && numbers(c.times) && numbers(c.baseline, c.times.length) && (c.fitted === undefined || numbers(c.fitted, c.times.length)) && (c.fittedRmse === undefined || numeric(c, ["fittedRmse"])) && Array.isArray(c.observations) && c.observations.length <= 10000 && c.observations.every(o => record(o) && numeric(o, ["time", "value", "baseline"]) && (o.end === undefined || numeric(o, ["end"])) && (o.fitted === undefined || numeric(o, ["fitted"]))))) return undefined;
  if (!raw.comparisons.every(c => {
    const curve = c.trend;
    if (curve === undefined) return raw.fitTarget !== REGRESSION_FIT_TARGET;
    return raw.fitTarget === REGRESSION_FIT_TARGET && record(curve) && curve.method === "ordinary-least-squares"
      && numeric(curve, ["slope", "intercept", "origin", "valueAtOrigin", "start", "end", "observationRmse"])
      && Number(curve.start) < Number(curve.end) && numbers(curve.times) && curve.times.length >= 2 && numbers(curve.values, curve.times.length)
      && curve.times[0] === curve.start && curve.times.at(-1) === curve.end && curve.times.every((time, index, times) => !index || time > times[index - 1])
      && c.observations.every((observation: Record<string, unknown>) => numeric(observation, ["trend"]));
  })) return undefined;
  return { ...raw, snapshot } as EstimationResult;
}

const key = (account: string, project: string) => JSON.stringify([account, project]);
let queue: Promise<unknown> = Promise.resolve();
function transaction<T>(account: string, project: string, value?: EstimationDocument): Promise<T> {
  const action = queue.then(() => new Promise<T>((resolve, reject) => {
    const opening = indexedDB.open("kelger-estimation", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("drafts");
    opening.onerror = () => reject(opening.error);
    let blocked = false;
    opening.onblocked = () => { blocked = true; reject(new Error("Estimation storage is blocked by another tab.")); };
    opening.onsuccess = () => {
      const db = opening.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => db.close();
      const tx = db.transaction("drafts", value ? "readwrite" : "readonly");
      const store = tx.objectStore("drafts");
      const request = value ? store.put(value, key(account, project)) : store.get(key(account, project));
      tx.oncomplete = () => { db.close(); resolve(request.result as T); };
      tx.onabort = tx.onerror = () => { db.close(); reject(tx.error ?? new Error("Could not save estimation data.")); };
    };
  }));
  queue = action.catch(() => {}); return action;
}
export async function readEstimation(account: string, project: string): Promise<EstimationDocument | null> {
  const raw = await transaction<unknown>(account, project);
  if (raw === undefined) return null;
  return parseEstimationDocument(raw, true);
}
export function writeEstimation(account: string, project: string, value: EstimationDocument): Promise<void> {
  return transaction<void>(account, project, value);
}
