import { expect, it } from "vitest";
import { emptyEstimation, estimationLastFit, type EstimationDocument } from "./estimation-storage";
import { estimationDocumentKey, mergeEstimationDocuments, restoreMatchingEstimationReports } from "./estimation-sync";
import { runEstimation } from "./estimation";

const draft = (): EstimationDocument => ({ ...emptyEstimation(), series: [{ id: "s", targetId: "stock", measurement: "point", units: "people", weight: "1", scale: "", rows: [{ time: "1", end: "", value: "4" }], parameters: [{ id: "rate", start: "2", min: "0", max: "10" }] }] });
it("merges independent observation cells, bounds and fitting settings", () => {
  const base = draft(), ours = draft(), theirs = draft();
  ours.series[0].rows[0].value = "5";
  theirs.series[0].rows[0].time = "1.25";
  theirs.series[0].parameters[0].max = "20";
  theirs.options.maxEvaluations = "500";
  const merged = mergeEstimationDocuments(base, ours, theirs);
  expect(merged.series[0].rows[0]).toEqual({ time: "1.25", end: "", value: "5" });
  expect(merged.series[0].parameters[0].max).toBe("20");
  expect(merged.options.maxEvaluations).toBe("500");
});
it("keeps independently added series and refuses simultaneous edits or removal of edited data", () => {
  const base = draft(), ours = draft(), theirs = draft();
  ours.series.push({ ...draft().series[0], id: "ours" });
  theirs.series.push({ ...draft().series[0], id: "theirs" });
  expect(mergeEstimationDocuments(base, ours, theirs).series.map(s => s.id)).toEqual(["s", "theirs", "ours"]);
  ours.series[0].rows[0].value = "5"; theirs.series[0].rows[0].value = "6";
  expect(() => mergeEstimationDocuments(base, ours, theirs)).toThrow(/REVISION_CONFLICT.*value/);
  theirs.series = [];
  expect(() => mergeEstimationDocuments(base, ours, theirs)).toThrow(/REVISION_CONFLICT/);
});
it("does not sync navigation state or mark key ordering as a content change", () => {
  const base = draft(), ours = draft();
  ours.options.selectedSeriesId = "s"; ours.cloud = { revision: 3, pending: false };
  ours.series[0].rows[0] = { value: "4", end: "", time: "1" };
  expect(estimationDocumentKey(base)).toBe(estimationDocumentKey(ours));
});
it("resumes disjoint offline changes against a newer shared document", () => {
  const base = draft(), ours = draft(), theirs = draft();
  ours.options.parameterTolerance = "0.001";
  theirs.series = [];
  const merged = mergeEstimationDocuments(base, ours, theirs);
  expect(merged.series).toEqual([]);
  expect(merged.options.parameterTolerance).toBe("0.001");
});
it("migrates a device graph only when its fit summary matches the canonical shared result", () => {
  const local = draft(); local.series[0].targetId = "rate"; local.series[0].units = "";
  local.series[0].rows = [{ time: "0", end: "", value: "4" }, { time: "2", end: "", value: "4" }];
  local.series[0].result = runEstimation({ snapshot: { revision: 1, nodes: [
    { id: "stock", label: "Stock", kind: "stock", initialValue: 0, x: 0, y: 0, detail: "" },
    { id: "rate", label: "Rate", kind: "variable", equation: "2", x: 0, y: 0, detail: "" },
  ], edges: [], settings: { initialTime: 0, finalTime: 2, timeStep: 1, savePer: 1, timeUnit: "month" } }, setup: { fitTarget: "linear-trend-v1", series: local.series, parameters: [{ id: "rate", start: 2, min: 0, max: 10 }], options: {} } });
  const shared = draft(); shared.series[0].targetId = "rate"; shared.series[0].lastFit = estimationLastFit(local.series[0]);
  expect(restoreMatchingEstimationReports(shared, local).series[0].result).toEqual(local.series[0].result);
  shared.series[0].lastFit!.occurredAt = "2020-01-01T00:00:00Z";
  expect(restoreMatchingEstimationReports(shared, local).series[0].result).toBeUndefined();
});
