import { expect, it } from "vitest";
import { estimationSetupForSelection, selectedEstimationSeries } from "./estimation-setup";
import { appendEstimationSetup, emptyEstimation, parseEstimationDocument, serializeEstimationSetup } from "./estimation-storage";

const document = () => ({ ...emptyEstimation(), series: [
  { id: "one", targetId: "stock", measurement: "point" as const, units: "people", weight: "10", scale: "0", rows: [{ time: "1.125", end: "", value: "4.5" }], parameters: [{ id: "rate", start: "2", min: "0", max: "10" }] },
  { id: "two", targetId: "flow", measurement: "rate" as const, units: "people/month", weight: "1", scale: "", rows: [{ time: "", end: "", value: "" }], parameters: [] },
] });

it("fits only the selected series with fixed weight and automatic scaling, without changing saved data", () => {
  const doc = document();
  const before = JSON.stringify(doc);
  expect(selectedEstimationSeries(doc)?.id).toBe("one");
  const setup = estimationSetupForSelection(doc);
  expect(setup.series).toHaveLength(1);
  expect(setup.series[0]).toEqual({ ...doc.series[0], parameters: undefined, weight: "1", scale: "" });
  expect(setup.parameters).toEqual([{ id: "rate", start: 2, min: 0, max: 10 }]);
  expect(JSON.stringify(doc)).toBe(before);
  expect(estimationSetupForSelection({ ...doc, options: { ...doc.options, selectedSeriesId: "two" } }).series[0].id).toBe("two");
  expect(estimationSetupForSelection({ ...doc, options: { ...doc.options, selectedSeriesId: "two" } }).parameters).toEqual([]);
});

it("retains the selection in setup JSON and remaps it to a fresh series ID on import", () => {
  const doc = document(); doc.options.selectedSeriesId = "two";
  const imported = parseEstimationDocument(JSON.parse(serializeEstimationSetup(doc)));
  expect(selectedEstimationSeries(imported)?.id).toBe("two");
  let sequence = 0;
  const merged = appendEstimationSetup(document(), imported, () => `import-${++sequence}`);
  expect(merged.series).toHaveLength(4);
  expect(selectedEstimationSeries(merged)).toMatchObject({ id: "import-2", targetId: "flow" });
});

it("handles empty libraries and deleted selections without fitting multiple series", () => {
  expect(estimationSetupForSelection(emptyEstimation()).series).toEqual([]);
  const doc = document(); doc.options.selectedSeriesId = "removed";
  expect(estimationSetupForSelection(doc).series.map(series => series.id)).toEqual(["one"]);
});
