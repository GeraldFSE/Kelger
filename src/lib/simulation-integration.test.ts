import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { checkModelDimensions } from "@/lib/dimensions";
import { INVENTORY_TASK_SETTINGS, INVENTORY_TASK_VALUES, inventoryTaskEdges, inventoryTaskNodes } from "@/lib/inventory-task-model";
import { fromSimulationSettings, parseModelSettings, toSimulationSettings, validateModelSettings, toModelSettingsDraft } from "@/lib/model-settings";
import { simulate } from "@/lib/simulation";
import { createSimulationRun, canCompareSimulationRun } from "@/lib/simulation-runs";
import { initialOverrides, reconcileOverrides, runSynthesim, sliderRange } from "@/lib/synthesim";

/**
 * Integration tests across the simulation surfaces: the Simulate button,
 * comparison runs, Simulate on each slider change and the project's time
 * bounds must all agree with one another and with the engine.
 */

const stock = (id: string, initialValue: number, extra: Partial<GraphNode> = {}): GraphNode => ({ id, label: id, kind: "stock", x: 0, y: 0, detail: "", initialValue, ...extra });
const variable = (id: string, equation: string, extra: Partial<GraphNode> = {}): GraphNode => ({ id, label: id, kind: "variable", x: 0, y: 0, detail: "", equation, ...extra });
const clouds: GraphNode[] = [{ id: "source", label: "source", kind: "cloud", x: 0, y: 0, detail: "" }, { id: "sink", label: "sink", kind: "cloud", x: 0, y: 0, detail: "" }];
const inflow = (id: string, to: string, equation: string, extra: Partial<GraphEdge> = {}): GraphEdge => ({ id, from: "source", to, kind: "flow", label: id, equation, ...extra });

describe("Simulate and slider mode agree", () => {
  it("slider mode at the constants' own values reproduces the Simulate run exactly", () => {
    const base = simulate(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS);
    const live = runSynthesim(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, initialOverrides(inventoryTaskNodes, inventoryTaskEdges));
    expect(live.errors).toEqual([]);
    expect(live.times).toEqual(base.points.map((point) => point.time));
    for (const series of base.series) expect(live.series[series.id]).toEqual(series.values);
  });

  it("moving the delay slider equals the panel's delay comparison run", () => {
    const { delayId } = INVENTORY_TASK_VALUES;
    for (const delayValue of INVENTORY_TASK_VALUES.delayValues) {
      const comparison = simulate(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, { delayId, delayValue });
      const live = runSynthesim(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, { ...initialOverrides(inventoryTaskNodes, inventoryTaskEdges), [delayId]: delayValue });
      expect(live.series.inventory).toEqual(comparison.series.find((series) => series.id === "inventory")!.values);
    }
  });

  it("moving the parameter slider equals the panel's parameter comparison run", () => {
    const { parameterId } = INVENTORY_TASK_VALUES;
    for (const parameterValue of INVENTORY_TASK_VALUES.parameterValues) {
      const comparison = simulate(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, { parameterId, parameterValue });
      const live = runSynthesim(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, { ...initialOverrides(inventoryTaskNodes, inventoryTaskEdges), [parameterId]: parameterValue });
      expect(live.series.inventory).toEqual(comparison.series.find((series) => series.id === "inventory")!.values);
    }
  });

  it("keeps sliders in step with the model: removed constants drop out, new ones join at their value, moved ones keep their slider value", () => {
    const moved = { ...initialOverrides(inventoryTaskNodes, inventoryTaskEdges), "delivery-delay": 6 };
    const withoutTarget = inventoryTaskNodes.filter((node) => node.id !== "target-inventory");
    const withExtra = [...inventoryTaskNodes, variable("Safety_stock", "20")];
    expect(Object.keys(reconcileOverrides(moved, withoutTarget, inventoryTaskEdges))).not.toContain("target-inventory");
    expect(reconcileOverrides(moved, withExtra, inventoryTaskEdges)).toMatchObject({ "delivery-delay": 6, Safety_stock: 20 });
    // A stale override for a deleted constant would otherwise fail the whole run.
    expect(runSynthesim(withoutTarget, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, reconcileOverrides(moved, withoutTarget, inventoryTaskEdges)).errors).not.toEqual([]);
    expect(runSynthesim(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, moved).errors).toEqual([]);
  });

  it("slider ranges never depend on where the slider currently is", () => {
    const range = sliderRange(3);
    expect(sliderRange(3)).toEqual(range);
    expect(range.min).toBeLessThan(3);
    expect(range.max).toBeGreaterThan(3);
    expect((range.max - range.min) / range.step).toBeGreaterThanOrEqual(100);
  });
});

describe("time bounds flow through every run", () => {
  it("round-trips project settings and applies them to Simulate and slider mode alike", () => {
    const draft = toModelSettingsDraft({ timeUnit: "week", initialTime: 0, finalTime: 30, timeStep: 0.5 });
    const validation = validateModelSettings(draft);
    expect(validation.ok).toBe(true);
    if (!validation.ok) return;
    const settings = toSimulationSettings(validation.settings);
    expect(settings).toEqual({ initialTime: 0, finalTime: 30, timeStep: 0.5, savePer: 0.5, timeUnit: "week" });
    expect(parseModelSettings(fromSimulationSettings(settings))).toEqual(validation.settings);
    const base = simulate(inventoryTaskNodes, inventoryTaskEdges, settings);
    const live = runSynthesim(inventoryTaskNodes, inventoryTaskEdges, settings, initialOverrides(inventoryTaskNodes, inventoryTaskEdges));
    expect(base.points).toHaveLength(61);
    expect(live.times.at(-1)).toBe(30);
    expect(live.series.inventory).toEqual(base.series.find((series) => series.id === "inventory")!.values);
  });

  it("refuses to overlay comparison runs made under different time bounds", () => {
    const first = createSimulationRun(simulate(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS), {}, { modelRevision: 1, nodes: inventoryTaskNodes });
    expect(canCompareSimulationRun(first, 1, INVENTORY_TASK_SETTINGS)).toBe(true);
    expect(canCompareSimulationRun(first, 1, { ...INVENTORY_TASK_SETTINGS, finalTime: 30 })).toBe(false);
    expect(canCompareSimulationRun(first, 2, INVENTORY_TASK_SETTINGS)).toBe(false);
  });
});

describe("regressions", () => {
  it("does not promise time scaling when the project has no time unit", () => {
    // Inferred units cannot scale: the checker must not claim ×12, and a per-month flow into an inferred-week model is a mismatch.
    const tank = stock("Tank", 0, { units: "litre" });
    const monthly = inflow("Fill", "Tank", "1", { units: "litre/month" });
    const weekly = inflow("Drain", "Tank", "1", { units: "litre/week", from: "Tank", to: "sink" });
    const issues = checkModelDimensions([tank, ...clouds], [monthly, weekly], undefined);
    expect(issues.some((issue) => issue.severity === "warning" && issue.message.includes("scaled ×"))).toBe(false);
    expect(issues.some((issue) => issue.severity === "error" && issue.message.includes("Mixed time units"))).toBe(true);
    // With the unit chosen, the same model runs and scales: 1 litre/month ≈ 0.23 litre/week in, 1 litre/week out.
    const chosen = simulate([tank, ...clouds], [monthly, weekly], { finalTime: 1, timeStep: 1, timeUnit: "week", allowNegativeStocks: true });
    expect(chosen.errors).toEqual([]);
    expect(chosen.series.find((series) => series.id === "Tank")!.values[1]).toBeCloseTo(12 / 52.1775 - 1, 4);
  });

  it("rejects a level function in a stock's INTEG box with a clear message instead of crashing the run", () => {
    const nodes = [stock("Level", 0, { equation: "DELAY3(Rate, 2)" }), variable("Rate", "5"), ...clouds];
    const result = simulate(nodes, [], { finalTime: 2 });
    const issue = result.issues.find((entry) => entry.code === "unsupported_function");
    expect(issue?.message).toContain("put DELAY or SMOOTH in a flow or variable");
    expect(issue?.nodeIds).toEqual(["Level"]);
    expect(result.errors.some((message) => message.includes("can only be used inside a simulation run"))).toBe(false);
  });

  it("scales a delay constant through a slider override the same as through the model", () => {
    const nodes = (lag: string) => [stock("Level", 0), variable("Input", "STEP(10, 0)"), variable("Lag", lag, { units: "month" }), variable("Out", "DELAY1(Input, Lag)"), ...clouds];
    const edges = [inflow("in", "Level", "Out")];
    const settings = { finalTime: 3, timeStep: 0.25, timeUnit: "year" };
    const direct = simulate(nodes("24"), edges, settings);
    const live = runSynthesim(nodes("12"), edges, settings, { Lag: 24 });
    expect(live.series.Out).toEqual(direct.points.map((point) => point.values.out));
  });
});
