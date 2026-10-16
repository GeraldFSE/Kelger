// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { chartVariableOptions } from "@/lib/chart-variables";
import type { GraphNode, GraphEdge } from "@/lib/demo-model";
import { simulate } from "@/lib/simulation";
import { createSimulationRun } from "@/lib/simulation-runs";
import { createSimulationGraphSvg, rememberSimulationGraph, simulationGraphVariables, type SimulationGraph } from "./simulation-graph-export";

const nodes: GraphNode[] = [
  { id: "a", label: "Tank A", kind: "stock", x: 0, y: 0, detail: "", initialValue: 10, units: "people" },
  { id: "b", label: "Tank B", kind: "stock", x: 100, y: 0, detail: "", initialValue: 0, units: "people" },
  { id: "rate", label: "Rate", kind: "variable", x: 50, y: 50, detail: "", equation: "1", units: "people/month" },
];
const edges: GraphEdge[] = [
  { id: "transfer", label: "Transfer", kind: "flow", from: "a", to: "b", equation: "Rate", units: "people/month" },
  { id: "link", from: "rate", to: "transfer" },
];
const settings = { initialTime: 0, finalTime: 2, timeStep: 0.5, savePer: 0.5, timeUnit: "month" };
function graph(revision = 7): SimulationGraph {
  const result = simulate(nodes, edges, settings, {}, { requireArrows: true });
  expect(result.errors).toEqual([]);
  return { run: createSimulationRun(result, {}, { modelRevision: revision, nodes, occurredAt: "2026-10-16T12:00:00.000Z" }), variables: chartVariableOptions(nodes, edges), title: "Transfer model" };
}
function svgDocument(svg: string) {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  expect(doc.querySelector("parsererror")).toBeNull();
  expect(doc.documentElement.tagName).toBe("svg");
  return doc;
}

describe("simulation graph export", () => {
  it("uses the complete plot width and exact time bounds for a window shorter than one time unit", () => {
    const result = simulate(nodes, edges, { ...settings, initialTime: 10, finalTime: 10.5, timeStep: 0.125, savePer: 0.125 });
    expect(result.errors).toEqual([]);
    const source = { ...graph(), run: createSimulationRun(result, {}, { modelRevision: 7, nodes }) };
    const doc = svgDocument(createSimulationGraphSvg(source));
    expect(doc.querySelector('path[aria-label="Tank A"]')?.getAttribute("d")?.split(" ").at(-1)).toMatch(/^L930,/);
    expect([...doc.querySelectorAll("text")].some(text => text.textContent === "10.5")).toBe(true);
  });
  it("renders a real successful simulation as a standalone SVG with stock curves and run metadata", () => {
    const source = graph();
    const svg = createSimulationGraphSvg(source);
    const doc = svgDocument(svg);
    expect(doc.querySelectorAll("path")).toHaveLength(2);
    expect(doc.querySelector('path[aria-label="Tank A"]')?.getAttribute("d")).toContain("L");
    expect(doc.querySelector('path[aria-label="Tank B"]')?.getAttribute("d")?.split(" ")).toHaveLength(source.run.points.length);
    expect(doc.documentElement.textContent).toContain("Tank A (people)");
    expect(doc.documentElement.textContent).toContain("Time (month)");
    expect(doc.documentElement.textContent).toContain("Revision 7");
    expect(doc.documentElement.textContent).toContain(source.run.occurredAt);
    expect(svg).not.toContain("NaN");
    expect(svg).not.toContain("Infinity");
    expect(doc.querySelector("script, foreignObject, image")).toBeNull();
  });

  it("exports selected variables and flows from saved run values with the chart's line colours", () => {
    const source = graph();
    const doc = svgDocument(createSimulationGraphSvg(source, ["transfer", "rate"]));
    expect([...doc.querySelectorAll("path")].map(path => path.getAttribute("aria-label"))).toEqual(["Transfer", "Rate"]);
    expect(doc.querySelector("path")?.getAttribute("stroke")).toBe("#2563eb");
    expect(doc.documentElement.textContent).toContain("Rate (people/month)");
    expect(simulationGraphVariables(source, [])).toEqual([]);
    expect(() => createSimulationGraphSvg(source, [])).toThrow(/Select at least one variable/);
  });

  it("keeps the last successful run after failures, qualitative replays or comparison runs", () => {
    const previous = graph();
    expect(rememberSimulationGraph(null, previous)).toBe(previous);
    const failed = { ...graph(8), run: { ...previous.run, errors: ["Invalid equation"] } };
    const cld = { ...previous, run: { ...previous.run, mode: "cld" as const } };
    const comparison = { ...previous, run: { ...previous.run, kind: "parameter" as const } };
    const empty = { ...previous, run: { ...previous.run, points: [] } };
    for (const candidate of [failed, cld, comparison, empty]) {
      expect(rememberSimulationGraph(previous, candidate)).toBe(previous);
      expect(rememberSimulationGraph(null, candidate)).toBeNull();
      expect(() => createSimulationGraphSvg(candidate)).toThrow(/successful Simulate/);
    }
    const next = graph(9);
    expect(rememberSimulationGraph(previous, next)).toBe(next);
    const doc = svgDocument(createSimulationGraphSvg(rememberSimulationGraph(previous, failed)!));
    expect(doc.documentElement.textContent).toContain("Revision 7");
    expect(doc.documentElement.textContent).not.toContain("Revision 8");
  });

  it("escapes model labels as text in a well-formed, script-free image", () => {
    const source = graph();
    source.title = '<script>alert("model")</script> & graph';
    source.variables = source.variables.map(variable => variable.id === "a" ? { ...variable, label: '<image href="bad"/> & Tank', units: 'people <& "units"' } : variable);
    const doc = svgDocument(createSimulationGraphSvg(source, ["a"]));
    expect(doc.querySelector("title")?.textContent).toContain(source.title);
    expect(doc.querySelector("path")?.getAttribute("aria-label")).toBe(source.variables.find(variable => variable.id === "a")!.label);
    expect(doc.querySelector("script, image")).toBeNull();
  });

  it("keeps paths finite across large positive and negative levels", () => {
    const source = graph();
    const large = { ...source, run: { ...source.run, series: source.run.series.map(series => series.id === "a" ? { ...series, values: source.run.points.map((_, index) => index % 2 ? 1e308 : -1e308) } : series) } };
    const svg = createSimulationGraphSvg(large);
    svgDocument(svg);
    expect(svg).not.toMatch(/NaN|Infinity/);
  });
});
