import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { appendEstimationSetup, emptyEstimation, estimationLastFit, parseEstimationDocument, readEstimation, serializeEstimationSetup, writeEstimation, type EstimationDocument, type EstimationSeries } from "./estimation-storage";
import { runEstimation, type EstimationInput } from "./estimation";

const series = (id = "s"): EstimationSeries => ({ id, targetId: "constant", measurement: "point", units: "", weight: "1", scale: "", rows: [{ time: "0.375", end: "", value: "4" }, { time: "1.625", end: "", value: "4" }], parameters: [{ id: "constant", start: "2", min: "0", max: "10" }] });
function report(): EstimationDocument {
  const input: EstimationInput = { snapshot: { nodes: [
    { id: "stock", label: "Stock", kind: "stock", x: 0, y: 0, detail: "", initialValue: 0 },
    { id: "constant", label: "Constant", kind: "variable", x: 0, y: 0, detail: "", equation: "2" },
  ], edges: [], revision: 0, settings: { initialTime: 0, finalTime: 2, timeStep: 1, savePer: 1, timeUnit: "month" } }, setup: { fitTarget: "linear-trend-v1", series: [series()], parameters: [{ id: "constant", start: 2, min: 0, max: 10 }], options: {} } };
  const result = runEstimation(input);
  const entry = { ...series(), result, snapshot: input.snapshot };
  return { ...emptyEstimation(), series: [{ ...entry, lastFit: estimationLastFit(entry) }, { ...series("other"), parameters: [] }] };
}

it("round-trips drafts and isolates accounts and projects", async () => {
  const draft = { ...emptyEstimation(), series: [series()] };
  await writeEstimation("a", "p", draft);
  expect(await readEstimation("a", "p")).toEqual(draft);
  expect(await readEstimation("b", "p")).toBeNull();
  expect(await readEstimation("a", "q")).toBeNull();
});

it("exports per-series inputs without reports, snapshots or fitted summaries", () => {
  const doc = report();
  const exported = JSON.parse(serializeEstimationSetup(doc));
  expect(Object.keys(exported)).toEqual(["format", "version", "series", "options"]);
  expect(exported.version).toBe(2);
  expect(exported.series[0].parameters).toEqual(series().parameters);
  expect(exported.series[1].parameters).toEqual([]);
  for (const entry of exported.series) {
    expect(entry.snapshot).toBeUndefined(); expect(entry.result).toBeUndefined(); expect(entry.lastFit).toBeUndefined();
  }
  expect(parseEstimationDocument(exported)).toEqual(exported);
});

it("appends independent series with fresh IDs and their own bounds while preserving existing fits", () => {
  const current = report(), imported = { ...emptyEstimation(), series: [{ ...series(), parameters: [{ id: "constant", start: "4", min: "1", max: "20" }] }] };
  const first = appendEstimationSetup(current, imported, () => "new");
  const second = appendEstimationSetup(first, imported, () => "new");
  expect(second.series.map(series => series.id)).toEqual(["s", "other", "new", "new-1"]);
  expect(second.series[0]).toEqual(current.series[0]);
  expect(second.series[0].parameters[0].max).toBe("10");
  expect(second.series[2].parameters[0].max).toBe("20");
  expect(second.series[2].result).toBeUndefined();
  expect(second.series[2].lastFit).toBeUndefined();
  expect(current.series).toHaveLength(2);
});

it("rejects unsupported, malformed or oversized setups and enforces 30 parameters per series", () => {
  expect(() => parseEstimationDocument({ ...emptyEstimation(), version: 3 })).toThrow(/supported/);
  expect(() => parseEstimationDocument({ ...emptyEstimation(), series: [{ id: "bad" }] })).toThrow(/malformed/);
  expect(() => parseEstimationDocument({ ...emptyEstimation(), series: [{ ...series(), parameters: Array.from({ length: 31 }, (_, index) => ({ id: String(index), start: "1", min: "0", max: "2" })) }] })).toThrow(/30 unique parameters/);
  const current = { ...emptyEstimation(), series: [series()] };
  expect(() => appendEstimationSetup(current, { ...emptyEstimation(), series: Array.from({ length: 100 }, (_, index) => series(String(index))) }, () => "new")).toThrow(/100 series/);
  expect(() => appendEstimationSetup(current, { ...emptyEstimation(), series: [{ ...series(), rows: Array.from({ length: 10_000 }, () => series().rows[0]) }] }, () => "new")).toThrow(/10,000/);
});

it("restores a report only for its originating series and rejects a report copied to another series", async () => {
  const doc = report();
  await writeEstimation("owner", "reports", doc);
  const restored = await readEstimation("owner", "reports");
  expect(restored?.series[0].result?.parameters[0].estimated).toBeCloseTo(4, 4);
  expect(restored?.series[0].result?.comparisons[0].trend?.times).toEqual([0.375, 1, 1.625]);
  expect(restored?.series[1].result).toBeUndefined();
  const copied = structuredClone(doc);
  copied.series[1] = { ...copied.series[1], result: doc.series[0].result, snapshot: doc.series[0].snapshot, lastFit: doc.series[0].lastFit };
  expect(parseEstimationDocument(copied, true).series[1].result).toBeUndefined();
  expect(parseEstimationDocument(copied, true).series[1].lastFit).toBeUndefined();
  copied.series[0].result!.comparisons[0].trend!.values = [1];
  expect(parseEstimationDocument(copied, true).series[0].result).toBeUndefined();
});

it("migrates legacy parameters and reports to the known fit owner even if another series is selected", () => {
  const doc = report(), { parameters, result, snapshot, lastFit, ...data } = doc.series[0];
  const { parameters: unused, ...other } = doc.series[1]; void unused;
  const legacy = { ...emptyEstimation(), version: 1, series: [data, other], parameters, result, snapshot, lastFit, options: { ...doc.options, selectedSeriesId: "other" } };
  const restored = parseEstimationDocument(legacy, true);
  expect(restored.series[0].parameters).toEqual(parameters);
  expect(restored.series[0].result).toEqual(result);
  expect(restored.series[1].parameters).toEqual([]);
  expect(restored.series[1].result).toBeUndefined();
  const cloudLegacy = { ...legacy, result: undefined, snapshot: undefined, lastFit: { ...lastFit, seriesId: undefined } };
  expect(parseEstimationDocument(cloudLegacy, true).legacyLastFit?.parameters[0].estimated).toBeCloseTo(4, 4);
  expect(parseEstimationDocument(cloudLegacy, true).series.every(series => !series.lastFit)).toBe(true);
  expect(parseEstimationDocument(cloudLegacy, true).series.every(series => !series.parameters.length)).toBe(true);
  expect(parseEstimationDocument(cloudLegacy, true).legacyParameters).toEqual(parameters);
});

it("upgrades legacy setup inputs without trusting imported reports and rejects unknown fitting methods", () => {
  const { parameters, ...data } = series();
  const imported = parseEstimationDocument({ ...emptyEstimation(), version: 1, series: [data], parameters, result: { parameters: [{ estimated: 99 }] }, snapshot: { nodes: [{ id: "unrelated" }] } });
  expect(imported.series[0].parameters).toEqual(parameters);
  expect(imported.series[0].result).toBeUndefined();
  expect(imported.options.fitTarget).toBe("linear-trend-v1");
  expect(() => parseEstimationDocument({ ...emptyEstimation(), options: { ...emptyEstimation().options, fitTarget: "unknown" } })).toThrow(/fitting method/);
});
