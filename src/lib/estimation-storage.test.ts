import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { emptyEstimation, parseEstimationDocument, readEstimation, writeEstimation } from "./estimation-storage";
import { runEstimation, type EstimationInput } from "./estimation";

it("round-trips drafts and isolates accounts and projects", async () => {
  const draft = emptyEstimation(); draft.options.maxEvaluations = "500";
  await writeEstimation("a", "p", draft);
  expect(await readEstimation("a", "p")).toEqual(draft);
  expect(await readEstimation("b", "p")).toBeNull();
  expect(await readEstimation("a", "q")).toBeNull();
});
it("rejects unsupported imports and does not trust imported parameter results", () => {
  expect(() => parseEstimationDocument({ ...emptyEstimation(), version: 2 })).toThrow(/supported/);
  expect(() => parseEstimationDocument({ ...emptyEstimation(), series: [{ id: "bad" }] })).toThrow(/malformed/);
  expect(parseEstimationDocument({ ...emptyEstimation(), result: { parameters: [{ estimated: 99 }] } }).result).toBeUndefined();
});

it("restores a computed report for inspection, preserving its provenance", async () => {
  const input: EstimationInput = { snapshot: { nodes: [
    { id: "stock", label: "Stock", kind: "stock", x: 0, y: 0, detail: "", initialValue: 0 },
    { id: "constant", label: "Constant", kind: "variable", x: 0, y: 0, detail: "", equation: "2" },
  ], edges: [], revision: 0, settings: { initialTime: 0, finalTime: 2, timeStep: 1, savePer: 1, timeUnit: "month" } }, setup: {
    series: [{ id: "s", targetId: "constant", measurement: "point", units: "", rows: [{ time: "1", end: "", value: "4" }], weight: "1", scale: "" }], parameters: [{ id: "constant", start: 2, min: 0, max: 10 }], options: {},
  } };
  const result = runEstimation(input);
  await writeEstimation("report-owner", "p", { ...emptyEstimation(), series: input.setup.series, parameters: [{ id: "constant", start: "2", min: "0", max: "10" }], snapshot: input.snapshot, result });
  const restored = await readEstimation("report-owner", "p");
  expect(restored?.result?.parameters[0].estimated).toBeCloseTo(4, 4);
  expect(restored?.result?.snapshot.revision).toBe(0);
  expect(restored?.result?.comparisons[0].observations[0].value).toBe(4);
});
