import { describe, expect, it } from "vitest";
import { parseExpression, expressionReferences } from "./equation";
import { checkExpression, evaluateExpression, simulate } from "./simulation";
import { checkModelDimensions } from "./dimensions";
import { variableCauses } from "./equation-causes";
import { missingArrowIssues } from "./equation-arrows";
import { createSessionFile, parseSessionFile } from "./session-file";
import type { GraphNode, GraphEdge } from "./demo-model";

describe("displayed variable names in equations", () => {
  it.each(["test variable", "TEST Variable", "test_variable", "test   variable", "test\nvariable"])("resolves %j to the same variable", (name) => {
    expect(expressionReferences(parseExpression(`${name} + 1`))).toEqual(["test_variable"]);
    expect(checkExpression(`${name} + 1`, ["test variable"]).ok).toBe(true);
    expect(evaluateExpression(`${name} + 1`, new Map([["test_variable", 3]]))).toBe(4);
  });

  it("keeps functions, time controls, scientific notation and operator precedence working", () => {
    const values = new Map([["test_variable", 4], ["other_variable", 2], ["time_step", 1]]);
    expect(evaluateExpression("IF THEN ELSE(test variable > other variable, MAX(test variable, 2) / TIME STEP, 0) + 1e-3", values)).toBeCloseTo(4.001);
    expect(evaluateExpression("WITH LOOKUP(test variable, ((0,0),(4,8)))", values)).toBe(8);
    expect(expressionReferences(parseExpression("SMOOTH(test variable, adjustment time)"))).toEqual(["test_variable", "adjustment_time"]);
    expect(checkExpression("unknown variable + 1", ["test variable"])).toMatchObject({ ok: false, unknownReferences: ["unknown_variable"] });
    expect(() => parseExpression("2 3")).toThrow();
    expect(() => parseExpression("test variable +")).toThrow();
  });

  it("uses spaced nurse names consistently in simulation, units, inputs, arrows and export", () => {
    const node = (id: string, label: string, equation: string): GraphNode => ({ id, label, equation, kind: "variable", units: "people/year", x: 0, y: 0, detail: "" });
    const nodes: GraphNode[] = [
      node("experienced", "productive output of experienced nurses", "4"),
      node("new", "productive output of New Nurses", "2"),
      node("total", "total productive output", "productive output of experienced nurses+productive output of new nurses"),
      { id: "stock", label: "Nurses", kind: "stock", units: "people", initialValue: 100, x: 0, y: 0, detail: "" },
      { id: "cloud", label: "Outside", kind: "cloud", x: 0, y: 0, detail: "" },
    ];
    const edges: GraphEdge[] = [
      { id: "hire", label: "New hires", from: "cloud", to: "stock", kind: "flow", units: "people/year", equation: "total productive output" },
      { id: "a", from: "experienced", to: "total" },
      { id: "b", from: "new", to: "total" },
      { id: "c", from: "total", to: "hire" },
    ];
    expect(checkModelDimensions(nodes, edges, "year")).toEqual([]);
    expect(missingArrowIssues(nodes, edges)).toEqual([]);
    expect(variableCauses(nodes[2], nodes, edges).map((cause) => cause.id)).toEqual(["experienced", "new"]);
    const settings = { initialTime: 0, finalTime: 2, timeStep: 1, timeUnit: "year" };
    const result = simulate(nodes, edges, settings, {}, { requireArrows: true });
    expect(result.errors).toEqual([]);
    expect(result.series.find((series) => series.id === "stock")?.values).toEqual([100, 106, 112]);
    const underscoredNodes = nodes.map((node) => ({ ...node, equation: node.equation?.replaceAll(" ", "_") }));
    const underscoredEdges = edges.map((edge) => ({ ...edge, equation: edge.equation?.replaceAll(" ", "_") }));
    expect(simulate(underscoredNodes, underscoredEdges, settings).points).toEqual(result.points);
    const parsed = parseSessionFile(JSON.parse(JSON.stringify(createSessionFile("names", "Names", nodes, edges))));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value.nodes[2].equation).toBe(nodes[2].equation);
    expect(simulate(parsed.value.nodes, parsed.value.edges, settings).points).toEqual(result.points);
  });
});
