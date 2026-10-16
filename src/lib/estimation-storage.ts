import { parseSessionFile } from "@/lib/session-file";
import { parseModelSettings, toSimulationSettings } from "@/lib/model-settings";
import type { EstimationResult, EstimationSnapshot } from "@/lib/estimation";
import type { ObservationSeries } from "@/lib/estimation-observations";

export type ParameterDraft = { id: string; start: string; min: string; max: string };
export type EstimationDocument = {
  format: "kelger-estimation"; version: 1;
  series: ObservationSeries[]; parameters: ParameterDraft[];
  options: { maxEvaluations: string; parameterTolerance: string; errorTolerance: string };
  snapshot?: EstimationSnapshot;
  result?: EstimationResult;
};
export const emptyEstimation = (): EstimationDocument => ({ format: "kelger-estimation", version: 1, series: [], parameters: [], options: { maxEvaluations: "1500", parameterTolerance: "0.000001", errorTolerance: "0.00000001" } });
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const strings = (v: unknown, keys: string[]) => record(v) && keys.every(k => typeof v[k] === "string");

export function parseEstimationDocument(value: unknown, restoreReport = false): EstimationDocument {
  if (!record(value) || value.format !== "kelger-estimation" || value.version !== 1 || !Array.isArray(value.series) || value.series.length > 100 || !Array.isArray(value.parameters) || value.parameters.length > 30 || !strings(value.options, ["maxEvaluations", "parameterTolerance", "errorTolerance"])) throw new Error("Choose a supported estimation JSON file.");
  const ids = new Set<string>(); let count = 0;
  for (const s of value.series) {
    if (!strings(s, ["id", "targetId", "measurement", "units", "weight", "scale"]) || !record(s) || !["point", "rate", "total", "average"].includes(s.measurement as string) || ids.has(s.id as string) || !Array.isArray(s.rows) || !s.rows.every(r => strings(r, ["time", "end", "value"]))) throw new Error("The observation series are malformed.");
    ids.add(s.id as string); count += s.rows.length;
  }
  if (count > 10_000 || !value.parameters.every(p => strings(p, ["id", "start", "min", "max"]))) throw new Error("The estimation data is too large or has invalid parameters.");
  let snapshot: EstimationSnapshot | undefined;
  if (value.snapshot !== undefined) {
    if (!record(value.snapshot)) throw new Error("Invalid model snapshot.");
    const model = parseSessionFile(value.snapshot);
    const settings = parseModelSettings(value.snapshot.settings);
    if (!model.ok || !settings || !Number.isInteger(value.snapshot.revision) || Number(value.snapshot.revision) < 0) throw new Error("The model snapshot is invalid.");
    snapshot = { nodes: model.value.nodes, edges: model.value.edges, settings: toSimulationSettings(settings), revision: Number(value.snapshot.revision) };
  }
  // Local reports may be restored for inspection, but the UI requires a fresh fit to apply them.
  // Imports keep setup only: an external result must never become an executable model edit.
  const result = restoreReport && snapshot ? parseReport(value.result, snapshot) : undefined;
  return { format: "kelger-estimation", version: 1, series: value.series as ObservationSeries[], parameters: value.parameters as ParameterDraft[], options: value.options as EstimationDocument["options"], ...(snapshot ? { snapshot } : {}), ...(result ? { result } : {}) };
}

function parseReport(raw: unknown, snapshot: EstimationSnapshot): EstimationResult | undefined {
  const numeric = (r: Record<string, unknown>, fields: string[]) => fields.every(k => typeof r[k] === "number" && Number.isFinite(r[k]));
  const numbers = (v: unknown, length?: number): v is number[] => Array.isArray(v) && v.length <= 50001 && (length === undefined || v.length === length) && v.every(n => typeof n === "number" && Number.isFinite(n));
  if (!record(raw) || !strings(raw, ["setupKey", "occurredAt", "status"]) || !["preview", "converged", "limit", "insensitive", "failed"].includes(raw.status as string) || !numeric(raw, ["elapsedMs", "baselineError", "evaluations", "invalidEvaluations"]) || (raw.fittedError !== undefined && !numeric(raw, ["fittedError"])) || !Array.isArray(raw.parameters) || raw.parameters.length > 30 || !Array.isArray(raw.comparisons) || raw.comparisons.length > 100) return undefined;
  if (!raw.parameters.every(p => record(p) && strings(p, ["id", "label"]) && numeric(p, ["start", "min", "max", "estimated", "original"]) && Number(p.min) < Number(p.max) && Number(p.estimated) >= Number(p.min) && Number(p.estimated) <= Number(p.max))) return undefined;
  if (!raw.comparisons.every(c => record(c) && strings(c, ["id", "measurement", "units"]) && record(c.target) && strings(c.target, ["id", "label", "kind"]) && numeric(c, ["baselineRmse", "weight", "scale"]) && numbers(c.times) && numbers(c.baseline, c.times.length) && (c.fitted === undefined || numbers(c.fitted, c.times.length)) && (c.fittedRmse === undefined || numeric(c, ["fittedRmse"])) && Array.isArray(c.observations) && c.observations.length <= 10000 && c.observations.every(o => record(o) && numeric(o, ["time", "value", "baseline"]) && (o.end === undefined || numeric(o, ["end"])) && (o.fitted === undefined || numeric(o, ["fitted"]))))) return undefined;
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
