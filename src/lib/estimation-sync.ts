import { estimationCloudDocument } from "@/lib/estimation-shared-document";
import { estimationLastFit, parseEstimationDocument, type EstimationDocument } from "@/lib/estimation-storage";
import type { EstimationResult } from "@/lib/estimation";

const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)])) : value;
const equal = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
export const sameEstimationResult = (a: EstimationResult, b: EstimationResult) => equal(a, b);
export const estimationDocumentKey = (doc: EstimationDocument) => JSON.stringify(canonical(estimationCloudDocument(doc)));
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function keepEstimationSelection(remote: EstimationDocument, local: EstimationDocument) {
  const selectedSeriesId = remote.series.some(series => series.id === local.options.selectedSeriesId) ? local.options.selectedSeriesId : remote.series[0]?.id;
  return { ...remote, options: { ...remote.options, ...(selectedSeriesId ? { selectedSeriesId } : {}) } };
}

/** Upgrade an old device-only graph only when its complete fit summary matches the shared record. */
export function restoreMatchingEstimationReports(shared: EstimationDocument, cached: EstimationDocument): EstimationDocument {
  return { ...shared, series: shared.series.map(series => {
    const local = cached.series.find(item => item.id === series.id && item.targetId === series.targetId);
    return !series.result && local?.result && equal(estimationLastFit(series), estimationLastFit(local)) ? { ...series, result: local.result, snapshot: local.result.snapshot } : series;
  }) };
}

/** Three-way merge: independent fields combine; simultaneous edits to one field never overwrite silently. */
export function mergeEstimationDocuments(base: EstimationDocument, local: EstimationDocument, remote: EstimationDocument): EstimationDocument {
  function merge(before: unknown, ours: unknown, theirs: unknown, path: string): unknown {
    if (equal(ours, before)) return theirs;
    if (equal(theirs, before) || equal(ours, theirs)) return ours;
    const field = path.split(".").at(-1)!;
    if (["result", "snapshot", "lastFit", "legacyLastFit"].includes(field)) throw new Error(`ESTIMATION_REVISION_CONFLICT: both users changed ${path}. Export your setup before loading the shared version.`);
    if (Array.isArray(ours) && Array.isArray(theirs) && Array.isArray(before)) {
      if (field === "series" || field === "parameters") {
        const keyed = (array: unknown[]) => new Map(array.map(item => [String((item as { id: string }).id), item]));
        const b = keyed(before), a = keyed(ours), c = keyed(theirs);
        return [...new Set([...c.keys(), ...a.keys()])].flatMap(id => { const value = merge(b.get(id), a.get(id), c.get(id), `${path}.${id}`); return value === undefined ? [] : [value]; });
      }
      if (field === "rows" && ours.length === before.length && theirs.length === before.length) return ours.map((value, index) => merge(before[index], value, theirs[index], `${path}.${index + 1}`));
    }
    if (record(ours) && record(theirs) && record(before)) return Object.fromEntries([...new Set([...Object.keys(before), ...Object.keys(ours), ...Object.keys(theirs)])].flatMap(key => {
      const value = merge(before[key], ours[key], theirs[key], `${path}.${key}`); return value === undefined ? [] : [[key, value]];
    }));
    throw new Error(`ESTIMATION_REVISION_CONFLICT: both users changed ${path}. Export your setup before loading the shared version.`);
  }
  return keepEstimationSelection(parseEstimationDocument(merge(estimationCloudDocument(base), estimationCloudDocument(local), estimationCloudDocument(remote), "estimation"), true), local);
}
