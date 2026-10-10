import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { simulate } from "@/lib/simulation";

const node = (id: string, kind: GraphNode["kind"], extra: Partial<GraphNode> = {}): GraphNode => ({ id, label: id, kind, x: 0, y: 0, detail: "", ...extra });

describe("causal loop diagram replay checks", () => {
  it("names a link that points outside the diagram and a link with no sign", () => {
    const nodes = [node("a", "variable"), node("b", "variable"), node("R", "loop")];
    const edges: GraphEdge[] = [
      { id: "ab", from: "a", to: "b", label: "Word of mouth" },
      { id: "ghost", from: "a", to: "gone" },
    ];
    const run = simulate(nodes, edges);
    expect(run.mode).toBe("cld");
    expect(run.errors).toEqual([
      "Word of mouth needs a + or - polarity before the CLD can be animated.",
      "This causal link points to an element that is not part of the CLD.",
    ]);
    expect(run.points).toEqual([]);
  });

  it("needs two variables and a link before it can replay", () => {
    expect(simulate([node("a", "variable")], []).errors).toEqual([
      "Add at least two variables before running a CLD animation.",
      "Add at least one causal link before running a CLD animation.",
    ]);
  });

  it("replays a signed loop, lighting each link in turn", () => {
    const run = simulate([node("a", "variable"), node("b", "variable")], [{ id: "ab", from: "a", to: "b", polarity: "+" }, { id: "ba", from: "b", to: "a", polarity: "-" }]);
    expect(run.errors).toEqual([]);
    expect(run.points.flatMap((point) => point.activeEdgeIds ?? [])).toEqual(expect.arrayContaining(["ab", "ba"]));
  });
});

describe("older models with flow nodes", () => {
  it("runs a flow node wired to its stock and lights the flow, its stock and the wires while it moves", () => {
    const nodes = [node("cloud", "cloud"), node("Fill", "flow", { equation: "2" }), node("Tank", "stock", { initialValue: 0 })];
    const edges: GraphEdge[] = [{ id: "c-f", from: "cloud", to: "Fill" }, { id: "f-t", from: "Fill", to: "Tank" }];
    const run = simulate(nodes, edges, { finalTime: 3, timeStep: 1 });
    expect(run.errors).toEqual([]);
    expect(run.series.find((series) => series.id === "Tank")?.values).toEqual([0, 2, 4, 6]);
    const active = run.points[1];
    expect(active.activeNodeIds).toEqual(expect.arrayContaining(["Fill", "Tank", "cloud"]));
    expect(active.activeEdgeIds).toEqual(expect.arrayContaining(["c-f", "f-t"]));
  });

  it("lights nothing while the flow is zero", () => {
    const nodes = [node("cloud", "cloud"), node("Fill", "flow", { equation: "0" }), node("Tank", "stock", { initialValue: 5 })];
    const run = simulate(nodes, [{ id: "c-f", from: "cloud", to: "Fill" }, { id: "f-t", from: "Fill", to: "Tank" }], { finalTime: 2, timeStep: 1 });
    expect(run.points.every((point) => (point.activeNodeIds ?? []).length === 0)).toBe(true);
  });
});
