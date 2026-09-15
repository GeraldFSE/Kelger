import { expect, it } from "vitest";
import { buildStockChartLines } from "./simulation-chart";
import { simulateModel } from "@/lib/simulation";

it("plots every stock for every run, with stable stock colors and distinct run styles", () => {
  const result = simulateModel([
    { id: "a", label: "Stock A", kind: "stock", initialValue: 10, x: 0, y: 0, detail: "", units: "people" },
    { id: "b", label: "Stock B", kind: "stock", initialValue: 20, x: 100, y: 0, detail: "", units: "people" },
  ], [{ id: "flow", kind: "flow", from: "a", to: "b", label: "Transfer", equation: "1" }], 2);
  const lines = buildStockChartLines([{ ...result, variantLabel: "Baseline", runId: "one" }, { ...result, variantLabel: "Comparison", runId: "two" }]);
  expect(lines).toHaveLength(4);
  expect(lines.map((line) => line.series.label)).toEqual(["Stock A", "Stock B", "Stock A", "Stock B"]);
  expect(lines[0].color).not.toBe(lines[1].color);
  expect(lines[0].color).toBe(lines[2].color);
  expect(lines[0].dash).not.toBe(lines[2].dash);
  expect(new Set(lines.map((line) => line.key)).size).toBe(4);
  expect(lines[0].series.units).toBe("people");
});
