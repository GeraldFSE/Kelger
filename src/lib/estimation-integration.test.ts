import { describe, expect, it } from "vitest";
import type { GraphNode, GraphEdge } from "./demo-model";
import { runEstimation, isEstimationStale, comparisonCsv, snapshotKey, type EstimationInput } from "./estimation";
import { simulate } from "./simulation";
import { handleEstimationRequest, type EstimationMessage } from "./estimation-worker";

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
