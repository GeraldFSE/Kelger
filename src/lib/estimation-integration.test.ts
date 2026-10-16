import { describe, expect, it } from "vitest";
import type { GraphNode, GraphEdge } from "./demo-model";
import { runEstimation, isEstimationStale, comparisonCsv, snapshotKey, type EstimationInput } from "./estimation";
import { simulate } from "./simulation";
import { handleEstimationRequest, type EstimationMessage } from "./estimation-worker";
import { REGRESSION_FIT_TARGET } from "./estimation-regression";

const nodes: GraphNode[] = [
  { id: "tank", label: "Tank", kind: "stock", initialValue: 0, x: 0, y: 0, detail: "", units: "people" },
  { id: "source", label: "Source", kind: "cloud", x: 0, y: 0, detail: "" },
  { id: "rate", label: "Rate", kind: "variable", equation: "2", x: 0, y: 0, detail: "", units: "people/month" },
  { id: "aux", label: "Aux", kind: "variable", equation: "Tank * 2", x: 0, y: 0, detail: "", units: "people" },
];
const edges: GraphEdge[] = [{ id: "in", label: "In", kind: "flow", from: "source", to: "tank", equation: "Rate", units: "people/month" }, { id: "a", from: "rate", to: "in" }, { id: "b", from: "tank", to: "aux" }];
export function fixture(): EstimationInput {
  return {
    snapshot: { nodes, edges, revision: 7, settings: { initialTime: 0, finalTime: 4, timeStep: 0.25, savePer: 0.25, timeUnit: "month" } },
    setup: { parameters: [{ id: "rate", start: 2, min: 0, max: 10 }], options: {}, series: [
      { id: "stock", targetId: "tank", measurement: "point", units: "people", weight: "1", scale: "", rows: [{ time: "1.125", end: "", value: "4.5" }, { time: "3", end: "", value: "12" }] },
      { id: "var", targetId: "aux", measurement: "point", units: "people", weight: "1", scale: "", rows: [{ time: "2", end: "", value: "16" }] },
      { id: "flow", targetId: "in", measurement: "total", units: "people", weight: "1", scale: "", rows: [{ time: "1", end: "3", value: "8" }] },
    ] },
  };
}

describe("estimation with the real simulator", () => {
  it("fits a response on a large offset without treating a small normalised error as insensitive", () => {
    const input: EstimationInput = { snapshot: { revision: 1, nodes: [
      { id: "stock", label: "Stock", kind: "stock", initialValue: 0, x: 0, y: 0, detail: "" },
      { id: "rate", label: "Rate", kind: "variable", equation: "2", x: 0, y: 0, detail: "" },
      { id: "response", label: "Response", kind: "variable", equation: "1000000000000 + Rate", x: 0, y: 0, detail: "" },
    ], edges: [{ id: "link", from: "rate", to: "response" }], settings: { initialTime: 0, finalTime: 2, timeStep: 0.25, savePer: 0.25, timeUnit: "month" } }, setup: {
      fitTarget: REGRESSION_FIT_TARGET, series: [{ id: "s", targetId: "response", measurement: "point", units: "", weight: "1", scale: "", rows: [{ time: "0.125", end: "", value: "1000000000004" }, { time: "1.875", end: "", value: "1000000000004" }] }],
      parameters: [{ id: "rate", start: 2, min: 0, max: 10 }], options: {},
    } };
    const result = runEstimation(input);
    expect(result.status).toBe("converged"); expect(result.baselineError).toBeGreaterThan(0);
    expect(result.fittedError).toBe(0); expect(result.parameters[0].estimated).toBeCloseTo(4, 3);
    expect(result.comparisons[0].fitted?.every(value => value === 1e12 + 4)).toBe(true);
    expect(isEstimationStale(result, input.snapshot, input.setup)).toBe(false);
  });
  it("fits the regression target rather than raw nonlinear observations, only over the observed span", () => {
    const input: EstimationInput = {
      snapshot: { revision: 1, settings: { initialTime: 0, finalTime: 4, timeStep: 0.25, savePer: 0.25, timeUnit: "month" },
        nodes: [
          { id: "stock", label: "Stock", kind: "stock", initialValue: 0, x: 0, y: 0, detail: "" },
          { id: "coefficient", label: "Coefficient", kind: "variable", equation: "0.5", x: 0, y: 0, detail: "" },
          { id: "response", label: "Response", kind: "variable", equation: "Coefficient * TIME ^ 2", x: 0, y: 0, detail: "" },
          { id: "time", label: "Time", kind: "shadow", shadowOf: "__time__", x: 0, y: 0, detail: "" },
        ], edges: [{ id: "link", from: "coefficient", to: "response" }, { id: "time-link", from: "time", to: "response" }] },
      setup: { fitTarget: REGRESSION_FIT_TARGET, parameters: [{ id: "coefficient", start: 0.5, min: 0, max: 2 }], options: {}, series: [
        { id: "s", targetId: "response", measurement: "point", units: "", weight: "1", scale: "", rows: [1, 2, 3].map(time => ({ time: String(time), end: "", value: String(time ** 2) })) },
      ] },
    };
    const result = runEstimation(input), comparison = result.comparisons[0];
    expect(result.fitTarget).toBe(REGRESSION_FIT_TARGET);
    expect(comparison.trend?.slope).toBeCloseTo(4, 10);
    expect(comparison.trend?.intercept).toBeCloseTo(-10 / 3, 10);
    const sampleTimes = Array.from({ length: 9 }, (_, index) => 1 + index / 4);
    const numerator = sampleTimes.reduce((sum, time, index) => sum + (index === 0 || index === 8 ? 0.5 : 1) * time ** 2 * (4 * time - 10 / 3), 0);
    const denominator = sampleTimes.reduce((sum, time, index) => sum + (index === 0 || index === 8 ? 0.5 : 1) * time ** 4, 0);
    expect(result.parameters[0].estimated).toBeCloseTo(numerator / denominator, 5);
    const direct = runEstimation({ ...input, setup: { ...input.setup, fitTarget: "observations" } });
    expect(direct.parameters[0].estimated).toBeCloseTo(1, 5);
    expect(Math.abs(result.parameters[0].estimated - direct.parameters[0].estimated)).toBeGreaterThan(0.02);
    expect(comparison.trend?.times).toEqual(sampleTimes);
    expect(comparison.times).toHaveLength(17);
    expect(comparison.observations.map(observation => observation.value)).toEqual([1, 4, 9]);
    expect(comparison.observations[0].trend).toBeCloseTo(2 / 3, 10);
    expect(comparison.fittedRmse!).toBeLessThan(comparison.baselineRmse);
    const extended = runEstimation({ ...input, snapshot: { ...input.snapshot, settings: { ...input.snapshot.settings, finalTime: 8 } } });
    expect(extended.parameters[0].estimated).toBeCloseTo(result.parameters[0].estimated, 8);
    expect(isEstimationStale(direct, input.snapshot, input.setup)).toBe(true);
  });
  it.each(["tank", "aux", "in"])("fits regression to %s with irregular times through the worker pipeline", targetId => {
    const input = fixture();
    const coefficient = targetId === "aux" ? 8 : 4;
    input.setup = { ...input.setup, fitTarget: REGRESSION_FIT_TARGET, series: [{ ...input.setup.series[0], targetId, measurement: targetId === "in" ? "rate" : "point", units: targetId === "in" ? "people/month" : "people",
      rows: [1.125, 2.875].map(time => ({ time: String(time), end: "", value: String(targetId === "in" ? 4 : coefficient * time) })) }] };
    const messages: EstimationMessage[] = [];
    handleEstimationRequest({ id: "regression", input, preview: false }, message => messages.push(message));
    const final = messages.at(-1)!;
    expect(final.type).toBe("complete");
    if (final.type !== "complete") throw new Error("No result");
    expect(final.result.parameters[0].estimated).toBeCloseTo(4, 4);
    expect(final.result.comparisons[0].trend?.times).toEqual([1.125, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 2.875]);
  });
  it("rejects incomplete regression inputs and legacy intervals without reinterpreting them", () => {
    const input = fixture(); input.setup.fitTarget = REGRESSION_FIT_TARGET;
    input.setup.series = [{ ...input.setup.series[0], rows: [{ time: "1", end: "", value: "4" }] }];
    expect(() => runEstimation(input)).toThrow(/two or more distinct times/);
    input.setup.series = [fixture().setup.series[2]];
    expect(() => runEstimation(input)).toThrow(/values at individual times/);
  });
  it.each([0.25, 0.5])("fits irregular observation times while keeping model curves on the %s time grid", timeStep => {
    const input = fixture();
    input.snapshot.settings = { ...input.snapshot.settings, timeStep, savePer: timeStep };
    input.setup.series = [
      { ...input.setup.series[0], rows: [0.13, 0.91, 2.67].map(time => ({ time: String(time), end: "", value: String(4 * time) })) },
      { ...input.setup.series[1], rows: [{ time: "1.82", end: "", value: String(8 * 1.82) }] },
      { ...input.setup.series[2], measurement: "rate", units: "people/month", rows: [0.07, 3.88].map(time => ({ time: String(time), end: "", value: "4" })) },
    ];
    const result = runEstimation(input);
    expect(result.status).toBe("converged");
    expect(result.parameters[0].estimated).toBeCloseTo(4, 4);
    expect(result.fittedError).toBeLessThan(1e-10);
    const modelTimes = Array.from({ length: 4 / timeStep + 1 }, (_, index) => index * timeStep);
    result.comparisons.forEach((comparison, index) => {
      expect(comparison.times).toEqual(modelTimes);
      expect(comparison.baseline).toHaveLength(modelTimes.length);
      expect(comparison.fitted).toHaveLength(modelTimes.length);
      expect(comparison.observations.map(observation => observation.time)).toEqual(input.setup.series[index].rows.map(row => Number(row.time)));
      comparison.observations.forEach(observation => expect(observation.fitted).toBeCloseTo(observation.value, 4));
    });
    expect(result.comparisons[0].observations[0].baseline).toBeCloseTo(0.26);
    expect(result.snapshot.settings.timeStep).toBe(timeStep);
  });
  it("recovers two parameters in a nonlinear stock-and-flow model", () => {
    const graph: GraphNode[] = [
      { id: "level", label: "Level", kind: "stock", initialValue: 100, x: 0, y: 0, detail: "", units: "people" },
      { id: "cloud", label: "Source", kind: "cloud", x: 0, y: 0, detail: "" },
      { id: "contact", label: "Contact", kind: "variable", equation: "3", x: 0, y: 0, detail: "", units: "people/month" },
      { id: "duration", label: "Duration", kind: "variable", equation: "2", x: 0, y: 0, detail: "", units: "month" },
    ];
    const flows: GraphEdge[] = [
      { id: "in", label: "In", kind: "flow", from: "cloud", to: "level", equation: "Contact", units: "people/month" },
      { id: "out", label: "Out", kind: "flow", from: "level", to: "cloud", equation: "Level / Duration", units: "people/month" },
      { id: "a", from: "contact", to: "in" }, { id: "b", from: "duration", to: "out" }, { id: "c", from: "level", to: "out" },
    ];
    const settings = { initialTime: 0, finalTime: 12, timeStep: 0.25, savePer: 0.25, timeUnit: "month" };
    const truth = simulate(graph, flows, settings, { parameterOverrides: { contact: 5, duration: 4 } }, { requireArrows: true });
    expect(truth.errors).toEqual([]);
    const rows = truth.series[0].values.flatMap((value, i) => i % 4 === 0 ? [{ time: String(truth.points[i].time), end: "", value: String(value) }] : []);
    const result = runEstimation({ snapshot: { nodes: graph, edges: flows, settings, revision: 0 }, setup: { series: [{ id: "s", targetId: "level", measurement: "point", units: "people", weight: "1", scale: "", rows }], parameters: [{ id: "contact", start: 3, min: 0, max: 10 }, { id: "duration", start: 2, min: 0.5, max: 8 }], options: { maxEvaluations: 3000 } } });
    expect(result.fittedError).toBeLessThan(1e-8);
    expect(result.parameters[0].estimated).toBeCloseTo(5, 2); expect(result.parameters[1].estimated).toBeCloseTo(4, 2);
  });
  it("ignores JSON object key and entity ordering when comparing snapshots", () => {
    const input = fixture();
    const other = { ...input.snapshot, nodes: input.snapshot.nodes.toReversed().map(n => Object.fromEntries(Object.entries(n).toReversed()) as GraphNode), edges: input.snapshot.edges.toReversed() };
    expect(snapshotKey(input.snapshot)).toBe(snapshotKey(other));
  });
  it("accepts restored setup provenance after JSON property reordering while still rejecting input edits", () => {
    const input = fixture(), result = runEstimation(input);
    const reorder = (value: unknown): unknown => Array.isArray(value) ? value.map(reorder) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).toReversed().map(([key, item]) => [key, reorder(item)])) : value;
    result.setupKey = JSON.stringify(reorder(input.setup));
    expect(isEstimationStale(result, input.snapshot, input.setup)).toBe(false);
    const changed = structuredClone(input.setup); changed.series[0].rows[0].value = "9";
    expect(isEstimationStale(result, input.snapshot, changed)).toBe(true);
    const oldResult = { ...result }; delete oldResult.algorithmVersion;
    expect(isEstimationStale(oldResult, input.snapshot, input.setup)).toBe(true);
  });
  it("recovers a known parameter against stock, variable and interval flow data without modifying the graph", () => {
    const input = fixture(), before = JSON.stringify(input);
    const result = runEstimation(input);
    expect(result.status).toBe("converged"); expect(result.parameters[0].estimated).toBeCloseTo(4, 4);
    expect(result.fittedError).toBeLessThan(1e-10); expect(result.baselineError).toBeGreaterThan(0);
    expect(result.comparisons.map(c => c.fittedRmse!)).toEqual(expect.arrayContaining([expect.any(Number)]));
    expect(JSON.stringify(input)).toBe(before);
    expect(comparisonCsv(result)).toContain('"Fitted","Residual"');
    expect(isEstimationStale(result, input.snapshot, input.setup)).toBe(false);
    expect(isEstimationStale(result, { ...input.snapshot, revision: 8 }, input.setup)).toBe(true);
    expect(isEstimationStale(result, input.snapshot, { ...input.setup, options: { maxEvaluations: 50 } })).toBe(true);
  });
  it("previews without parameters and respects missing arrows in all candidate runs", () => {
    const input = fixture(); input.setup.parameters = [];
    expect(runEstimation(input, true).status).toBe("preview");
    input.snapshot.edges = edges.filter(e => e.id !== "a");
    expect(() => runEstimation(input, true)).toThrow(/arrow/i);
  });
  it("sends progress, a completed fit or a useful failure through the worker protocol", () => {
    const messages: EstimationMessage[] = [];
    handleEstimationRequest({ id: "run-1", input: fixture(), preview: false }, m => messages.push(m));
    expect(messages[0].type).toBe("progress"); expect(messages.at(-1)?.type).toBe("complete");
    expect(messages.every(m => m.id === "run-1")).toBe(true);
    const input = fixture(); input.setup.series[0].targetId = "deleted";
    handleEstimationRequest({ id: "run-2", input, preview: false }, m => messages.push(m));
    expect(messages.at(-1)).toMatchObject({ type: "error", id: "run-2", message: expect.stringContaining("deleted") });
  });
});
