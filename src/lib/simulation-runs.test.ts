import { describe, expect, it } from "vitest";

import type { GraphNode } from "@/lib/demo-model";
import { simulate, type SimulationResult } from "@/lib/simulation";
import { canCompareSimulationRun, createSimulationRun, createSimulationRunExport, SIMULATION_VERSION, summarizeSeries, toSimulationRunSummary } from "@/lib/simulation-runs";

const nodes: GraphNode[] = [
  { id: "inventory", label: "Inventory", kind: "stock", x: 0, y: 0, detail: "", initialValue: 100 },
  { id: "source", label: "Source", kind: "cloud", x: 0, y: 0, detail: "" },
  { id: "lag", label: "Delivery delay", kind: "variable", x: 0, y: 0, detail: "", equation: "3" },
  { id: "rate", label: "Order rate", kind: "variable", x: 0, y: 0, detail: "", equation: "(120 - Inventory) / 2" },
];
const edges = [{ id: "deliveries", from: "source", to: "inventory", kind: "flow" as const, label: "Deliveries", equation: "DELAY3(Order_rate, Delivery_delay)" }];
const settings = { finalTime: 40, timeStep: 0.25, savePer: 1 };

const metrics = (values: number[]) => summarizeSeries({ id: "s", label: "S", kind: "stock", values }, values.map((_, index) => index));

describe("summary metrics", () => {
  it("reports final, min, max, peak time, overshoot and oscillation for a damped trajectory", () => {
    const result = metrics([100, 110, 118, 112, 104, 108, 110]);
    expect(result).toMatchObject({ initial: 100, final: 110, min: 100, max: 118, peakTime: 2, minTime: 0, netChange: 10, overshoot: 8, oscillating: 1 });
    expect(result.turningPoints).toBe(2);
  });

  it("reports no overshoot or oscillation for a monotone approach", () => {
    expect(metrics([0, 5, 8, 9.5, 10])).toMatchObject({ final: 10, max: 10, peakTime: 4, overshoot: 0, turningPoints: 0, oscillating: 0 });
  });

  it("ignores a settling wobble smaller than 2% of the range", () => {
    expect(metrics([100, 80, 90, 99.9, 100.05, 99.98, 100])).toMatchObject({ overshoot: 0.05, turningPoints: 1, oscillating: 0 });
  });

  it("is empty for a failed run", () => {
    expect(metrics([])).toMatchObject({ initial: 0, final: 0, oscillating: 0 });
  });
});

describe("createSimulationRun", () => {
  const base: SimulationResult = simulate(nodes, edges, settings);

  it("labels the base run and records revision and timestamp", () => {
    const run = createSimulationRun(base, {}, { modelRevision: 7, nodes, occurredAt: "2026-09-15T00:00:00.000Z", runId: "r1" });
    expect(run).toMatchObject({ runId: "r1", kind: "base", changedVariable: "Baseline", variantLabel: "Baseline", modelRevision: 7, occurredAt: "2026-09-15T00:00:00.000Z", delay: 0 });
    expect(run.value).toBeUndefined();
    expect(run.summaryMetrics.initial).toBe(100);
    expect(run.summaryMetrics.final).toBeGreaterThan(110);
  });

  it("names a delay run by the delay's label and value", () => {
    const variation = { delayId: "lag", delayValue: 6 };
    const run = createSimulationRun(simulate(nodes, edges, settings, variation), variation, { modelRevision: 8, nodes });
    expect(run).toMatchObject({ kind: "delay", changedVariable: "Delivery delay", changedVariableId: "lag", value: 6, variantLabel: "Delivery delay = 6" });
    expect(run.summaryMetrics).not.toEqual(createSimulationRun(base, {}, { modelRevision: 8, nodes }).summaryMetrics);
  });

  it("names a parameter run and keeps the deprecated parameterValue field", () => {
    const variation = { parameterId: "lag", parameterValue: 1 };
    const run = createSimulationRun(simulate(nodes, edges, settings, variation), variation, { modelRevision: 9, nodes });
    expect(run).toMatchObject({ kind: "parameter", changedVariable: "Delivery delay", value: 1, parameterValue: 1, variantLabel: "Delivery delay = 1" });
  });

  it("produces the PRD summary for the guide without series data or answer keys", () => {
    const run = createSimulationRun(base, { globalDelay: 2 }, { modelRevision: 3, nodes, runId: "r2", occurredAt: "2026-09-15T00:00:00.000Z" });
    const summary = toSimulationRunSummary(run);
    expect(summary).toEqual({ simulationVersion: SIMULATION_VERSION, settings: run.settings, overshootReference: "final_sample", runId: "r2", kind: "delay", changedVariable: "Delivery delay", value: 2, modelRevision: 3, occurredAt: "2026-09-15T00:00:00.000Z", stock: "Inventory", summaryMetrics: run.summaryMetrics });
    expect(Object.keys(summary)).not.toContain("series");
    const failed = createSimulationRun(simulate(nodes, edges, settings, { delayId: "lag", delayValue: 0 }), {}, { modelRevision: 3, nodes });
    expect(toSimulationRunSummary(failed).errors?.length).toBeGreaterThan(0);
  });

  it("separates an explicit target overshoot from peak above the final sample", () => {
    const run = createSimulationRun({ ...base, points: base.points.slice(0, 3), series: [{ id: "inventory", label: "Inventory", kind: "stock", values: [100, 113.5, 104.29] }] }, {}, { modelRevision: 3, nodes, stockId: "inventory", targetValue: 100 });
    expect(run.summaryMetrics).toMatchObject({ overshoot: 9.21, target: 100, targetOvershoot: 13.5 });
    expect(toSimulationRunSummary(run).overshootReference).toBe("final_sample");
  });

  it("requires the same baseline revision and time settings for a comparison", () => {
    const run = createSimulationRun(base, {}, { modelRevision: 3, nodes });
    expect(canCompareSimulationRun(run, 3, run.settings)).toBe(true);
    expect(canCompareSimulationRun(run, 4, run.settings)).toBe(false);
    expect(canCompareSimulationRun(run, 3, { ...run.settings, timeStep: 0.5 })).toBe(false);
    expect(canCompareSimulationRun(run, 3, { ...run.settings, allowNegativeStocks: false })).toBe(false);
  });

  it("exports settings, version, results and revision without model equations", () => {
    const run = createSimulationRun(base, {}, { modelRevision: 3, nodes });
    const exported = createSimulationRunExport([run]);
    expect(exported).toMatchObject({ schemaVersion: 1, simulationVersion: SIMULATION_VERSION });
    expect(exported.runs[0]).toMatchObject({ settings: run.settings, modelRevision: 3, series: run.series });
    expect(JSON.stringify(exported)).not.toContain("DELAY3(");
  });
});
