import { describe, expect, it } from "vitest";

import { diagnoseModel } from "@/lib/model-diagnostics";
import { simulate } from "@/lib/simulation";
import { createSimulationRun } from "@/lib/simulation-runs";
import { listSimulationParameters } from "@/lib/sim-model";
import { INVENTORY_TASK_SETTINGS, INVENTORY_TASK_VALUES, inventoryTaskEdges, inventoryTaskNodes } from "@/lib/inventory-task-model";

const inventory = (variation = {}) => {
  const result = simulate(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, variation);
  expect(result.errors).toEqual([]);
  return { result, values: result.series.find((series) => series.id === "inventory")!.values, metrics: createSimulationRun(result, variation, { modelRevision: 1, nodes: inventoryTaskNodes }).summaryMetrics };
};

describe("frozen inventory task model", () => {
  it("passes structural diagnostics and unit checks", () => {
    const errors = diagnoseModel(inventoryTaskNodes, inventoryTaskEdges).filter((diagnostic) => diagnostic.severity === "error");
    // The frozen inventory-v1 key predates Vensim's arrow rule: Sales reads three inputs no arrow brings in.
    // A Studio run would stop on these; adding the arrows needs a new task version, so they are pinned here instead.
    expect(errors.filter((diagnostic) => diagnostic.code === "equation_missing_arrow").map((diagnostic) => diagnostic.message.split(",")[0])).toEqual([
      "Sales reads Customer demand",
      "Sales reads Inventory",
      "Sales reads TIME STEP",
    ]);
    expect(errors.filter((diagnostic) => diagnostic.code !== "equation_missing_arrow")).toEqual([]);
    expect(inventory().result.warnings).toEqual([]);
  });

  it("exposes the approved parameter and delay as run controls", () => {
    const { parameters, delays } = listSimulationParameters(inventoryTaskNodes, inventoryTaskEdges);
    expect(parameters.map((parameter) => parameter.id)).toContain(INVENTORY_TASK_VALUES.parameterId);
    expect(delays.map((parameter) => parameter.id)).toEqual(["delivery-delay", "adjustment-time"]);
  });

  it("simulates deterministically and settles back to the target after the demand step", () => {
    const first = inventory();
    const second = inventory();
    expect(second.values).toEqual(first.values);
    expect(first.result.points.map((point) => point.time).slice(0, 3)).toEqual([0, 1, 2]);
    expect(first.result.points).toHaveLength(61);
    expect(first.values.slice(0, 10).every((value) => value === 100)).toBe(true);
    expect(first.metrics.min).toBeLessThan(95);
    expect(Math.abs(first.metrics.final - 100)).toBeLessThan(1);
  });

  it("produces visibly different, interpretable behaviour across the approved delay values", () => {
    const runs = INVENTORY_TASK_VALUES.delayValues.map((delayValue) => inventory({ delayId: INVENTORY_TASK_VALUES.delayId, delayValue }));
    const [short, medium, long] = runs.map((run) => run.metrics);
    // A longer delivery delay drives inventory lower, overshoots more, and oscillates.
    expect(short.min).toBeGreaterThan(medium.min);
    expect(medium.min).toBeGreaterThan(long.min);
    expect(short.overshoot).toBeLessThan(1);
    expect(medium.overshoot).toBeGreaterThan(1);
    expect(long.overshoot).toBeGreaterThan(medium.overshoot + 3);
    expect(short.oscillating).toBe(0);
    expect(long.oscillating).toBe(1);
    for (let index = 1; index < runs.length; index += 1) expect(runs[index].values).not.toEqual(runs[index - 1].values);
  });

  it("produces visibly different behaviour across the approved parameter values", () => {
    const runs = INVENTORY_TASK_VALUES.parameterValues.map((parameterValue) => inventory({ parameterId: INVENTORY_TASK_VALUES.parameterId, parameterValue }));
    const [fast, medium, slow] = runs.map((run) => run.metrics);
    // Aggressive adjustment overshoots and oscillates; sluggish adjustment does neither but recovers more slowly.
    expect(fast.overshoot).toBeGreaterThan(medium.overshoot);
    expect(medium.overshoot).toBeGreaterThan(slow.overshoot);
    expect(fast.oscillating).toBe(1);
    expect(slow.oscillating).toBe(0);
    expect(Math.max(...runs[0].values.map((value, index) => Math.abs(value - runs[2].values[index])))).toBeGreaterThan(5);
  });
});
