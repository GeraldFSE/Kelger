import { describe, expect, it } from "vitest";
import { simulate } from "./simulation";
import type { GraphNode, GraphEdge } from "./demo-model";
import { chartVariableOptions } from "./chart-variables";
import { mapObservationTable, measurementUnits, parseObservationTable, predictObservations, prepareObservations, type ObservationSeries } from "./estimation-observations";

export const nodes: GraphNode[] = [
  { id: "tank", label: "Tank", kind: "stock", initialValue: 0, x: 0, y: 0, detail: "", units: "people" },
  { id: "source", label: "Source", kind: "cloud", x: 100, y: 0, detail: "" },
  { id: "rate", label: "Rate", kind: "variable", equation: "2", x: 0, y: 0, detail: "", units: "people/month" },
  { id: "aux", label: "Aux", kind: "variable", equation: "Tank * 2", x: 0, y: 0, detail: "", units: "people" },
];
export const edges: GraphEdge[] = [{ id: "in", kind: "flow", from: "source", to: "tank", label: "In", equation: "Rate", units: "people/month" }, { id: "arrow", from: "rate", to: "in" }, { id: "aux-arrow", from: "tank", to: "aux" }];
const settings = { initialTime: 0, finalTime: 2, timeStep: 0.5, savePer: 0.5, timeUnit: "year" };
const targets = chartVariableOptions(nodes, edges);
export const observationSeries = (overrides: Partial<ObservationSeries> = {}): ObservationSeries => ({ id: "observed", targetId: "tank", measurement: "point", units: "people", rows: [{ time: "0.25", end: "", value: "6" }], weight: "1", scale: "", ...overrides });

describe("estimation observations", () => {
  it("keeps automatic scaling positive for subnormal observations", () => {
    const rows = Array.from({ length: 100 }, (_, index) => ({ time: String(index / 100), end: "", value: index ? "0" : String(Number.MIN_VALUE) }));
    const prepared = prepareObservations([observationSeries({ rows })], targets, settings);
    expect(prepared.errors).toEqual([]); expect(prepared.prepared[0].scale).toBe(Number.MIN_VALUE);
  });
  it("interpolates opposite large finite model values without overflowing their difference", () => {
    const graph: GraphNode[] = [
      { id: "stock", label: "Stock", kind: "stock", initialValue: 0, x: 0, y: 0, detail: "" },
      { id: "response", label: "Response", kind: "variable", equation: "1e308 * (TIME - 1)", x: 0, y: 0, detail: "" },
      { id: "time", label: "Time", kind: "shadow", shadowOf: "__time__", x: 0, y: 0, detail: "" },
    ];
    const run = simulate(graph, [{ id: "time-link", from: "time", to: "response" }], { initialTime: 0, finalTime: 2, timeStep: 2, savePer: 2 });
    expect(run.errors).toEqual([]);
    const prepared = prepareObservations([observationSeries({ targetId: "response", units: "", rows: [{ time: "1", end: "", value: "0" }] })], chartVariableOptions(graph, []), run.settings);
    expect(prepared.errors).toEqual([]);
    expect(predictObservations(run, prepared.prepared[0])).toEqual([0]);
  });
  it.each([
    ["tank", "point", "people"],
    ["rate", "point", "people/month"],
    ["in", "rate", "people/month"],
  ] as const)("bounds %s observations to the inclusive model time window", (targetId, measurement, units) => {
    const window = { ...settings, initialTime: 10, finalTime: 14 };
    const outside = observationSeries({ targetId, measurement, units, rows: [
      { time: "9.99", end: "", value: "1" },
      { time: "14.01", end: "", value: "2" },
    ] });
    const checked = prepareObservations([outside], targets, window);
    expect(checked.errors).toEqual([
      expect.objectContaining({ row: 0, field: "time", message: "Time is outside the simulation window. Use 10–14 year." }),
      expect.objectContaining({ row: 1, field: "time", message: "Time is outside the simulation window. Use 10–14 year." }),
    ]);
    const boundaries = { ...outside, rows: [{ time: "10", end: "", value: "1" }, { time: "14", end: "", value: "2" }] };
    expect(prepareObservations([boundaries], targets, window).errors).toEqual([]);
  });
  it("also reads legacy standalone flow nodes", () => {
    const graph = [...nodes, { id: "legacy", label: "Legacy flow", kind: "flow" as const, equation: "Rate", units: "people/month", x: 0, y: 0, detail: "" }];
    const links: GraphEdge[] = [{ id: "a", from: "source", to: "legacy" }, { id: "b", from: "legacy", to: "tank" }, { id: "c", from: "rate", to: "legacy" }, { id: "d", from: "tank", to: "aux" }];
    const run = simulate(graph, links, settings, {}, { requireArrows: true });
    expect(run.errors).toEqual([]);
    const prepared = prepareObservations([observationSeries({ targetId: "legacy", units: "people/month", measurement: "rate" })], chartVariableOptions(graph, links), run.settings);
    expect(prepared.errors).toEqual([]); expect(predictObservations(run, prepared.prepared[0])).toEqual([2]);
  });
  it("matches stocks, computed variables and constants at irregular times", () => {
    const run = simulate(nodes, edges, settings);
    expect(run.errors).toEqual([]);
    for (const [targetId, units, expected] of [["tank", "people", 6], ["aux", "people", 12], ["rate", "people/month", 2]] as const) {
      const prepared = prepareObservations([observationSeries({ targetId, units })], targets, run.settings);
      expect(prepared.errors).toEqual([]); expect(predictObservations(run, prepared.prepared[0])[0]).toBeCloseTo(expected);
    }
  });
  it("integrates Euler rates over partial intervals and converts rate time units for totals", () => {
    const run = simulate(nodes, edges.map(e => e.id === "in" ? { ...e, equation: "Rate * (1 + Time)" } : e), settings);
    const rows = [{ time: "0.25", end: "0.75", value: "1" }];
    for (const [measurement, units, expected] of [["total", "people", 15], ["average", "people/month", 2.5], ["rate", "people/month", 2.5]] as const) {
      const prepared = prepareObservations([observationSeries({ targetId: "in", measurement, units, rows })], targets, run.settings);
      expect(prepared.errors).toEqual([]); expect(predictObservations(run, prepared.prepared[0])[0]).toBeCloseTo(expected);
    }
    expect(measurementUnits(targets.find(t => t.id === "in")!, "total")).toBe("people");
  });
  it("keeps missing values missing, validates duplicates, units, bounds and scales", () => {
    const missing = observationSeries({ rows: [{ time: "0", end: "", value: "" }, { time: "1", end: "", value: "0" }] });
    const prepared = prepareObservations([missing], targets, settings);
    expect(prepared.prepared[0].observations).toHaveLength(1); expect(prepared.prepared[0].scale).toBe(1);
    const errors = prepareObservations([observationSeries({ units: "kg", scale: "0", rows: [{ time: "3", end: "", value: "1" }, { time: "3", end: "", value: "NaN" }] })], targets, settings).errors;
    expect(errors.map(e => e.message)).toEqual(expect.arrayContaining([expect.stringContaining("units"), expect.stringContaining("Scale"), expect.stringContaining("repeated"), expect.stringContaining("finite")]));
    expect(prepareObservations([observationSeries({ measurement: "total" })], targets, settings).errors[0].message).toMatch(/measurement/);
  });
  it("parses quoted CSV and pasted tables, maps columns, preserves blanks and rejects incomplete quotes", () => {
    const csv = parseObservationTable('\uFEFF"Time","Observed, people"\r\n0,1\r\n1,\r\n2,3');
    expect(csv[0][1]).toBe("Observed, people");
    expect(mapObservationTable(csv, { time: 0, value: 1 }, true)[1].value).toBe("");
    expect(parseObservationTable("0\t1\n1\t2")).toEqual([["0", "1"], ["1", "2"]]);
    expect(parseObservationTable('Time,"Observed\tpeople"\n0,1')[0]).toEqual(["Time", "Observed\tpeople"]);
    expect(() => parseObservationTable('0,"1')).toThrow(/unclosed/);
    expect(() => mapObservationTable(csv, { time: 0, value: 0 }, true)).toThrow(/different column/);
  });
});
