import { describe, expect, it } from "vitest";

import { INVENTORY_TASK_SETTINGS, inventoryTaskEdges, inventoryTaskNodes } from "@/lib/inventory-task-model";
import { initialOverrides, runSynthesim, sliderRange, sparklinePoints } from "@/lib/synthesim";

describe("simulate on each slider change", () => {
  it("builds Vensim-style slider ranges", () => {
    expect(sliderRange(0.5)).toEqual({ min: -1, max: 2, step: 0.02 });
    expect(sliderRange(2000)).toEqual({ min: -4000, max: 8000, step: 100 });
    expect(sliderRange(-3)).toEqual({ min: -6, max: 12, step: 0.1 });
    expect(sliderRange(0)).toEqual({ min: -10, max: 10, step: 0.1 });
  });

  it("seeds sliders from the constants and returns a trajectory for every computed element", () => {
    const overrides = initialOverrides(inventoryTaskNodes, inventoryTaskEdges);
    expect(overrides).toEqual({ "base-demand": 10, "demand-increase": 5, "target-inventory": 100, "adjustment-time": 4, "delivery-delay": 3 });
    // A constant that something points into is not an input, so it gets no slider.
    const informed = initialOverrides(inventoryTaskNodes, [...inventoryTaskEdges, { id: "x", from: "base-demand", to: "target-inventory", polarity: "+" }]);
    expect(Object.keys(informed)).not.toContain("target-inventory");
    const result = runSynthesim(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, overrides);
    expect(result.errors).toEqual([]);
    expect(Object.keys(result.series).sort()).toEqual(["customer-demand", "deliveries", "inventory", "order-rate", "sales"]);
    expect(result.series.inventory).toHaveLength(result.times.length);
    expect(result.times).toHaveLength(61);
  });

  it("changes the trajectories when a slider moves and reports errors instead of series", () => {
    const base = runSynthesim(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, initialOverrides(inventoryTaskNodes, inventoryTaskEdges));
    const slower = runSynthesim(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, { ...initialOverrides(inventoryTaskNodes, inventoryTaskEdges), "delivery-delay": 6 });
    expect(slower.series.inventory).not.toEqual(base.series.inventory);
    expect(Math.min(...slower.series.inventory)).toBeLessThan(Math.min(...base.series.inventory));
    const broken = runSynthesim(inventoryTaskNodes.map((node) => node.id === "inventory" ? { ...node, equation: "1 +" } : node), inventoryTaskEdges, INVENTORY_TASK_SETTINGS, {});
    expect(broken.series).toEqual({});
    expect(broken.errors.length).toBeGreaterThan(0);
  });

  it("draws an axis-free sparkline normalised to the series", () => {
    expect(sparklinePoints([0, 10], 64, 24)).toBe("2.0,22.0 62.0,2.0");
    expect(sparklinePoints([5, 5, 5], 64, 24)).toBe("2.0,12.0 32.0,12.0 62.0,12.0");
    expect(sparklinePoints([1], 64, 24)).toBe("");
  });
});
