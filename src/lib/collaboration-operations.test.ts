import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { applyRemoteEdgeDeletion, applyRemoteNodeDeletion, canApplyRemoteEdge } from "./collaboration-operations";

const node = (id: string): GraphNode => ({ id, label: id, detail: "", kind: "stock", x: 0, y: 0 });
const edge = (id: string, from: string, to: string, kind: GraphEdge["kind"] = "causal"): GraphEdge => ({ id, from, to, kind });

describe("remote collaboration graph operations", () => {
  it("accepts a causal arrow targeting a flow only when that flow exists", () => {
    const nodes = [node("source"), node("stock"), node("cloud")];
    const flow = edge("inflow", "cloud", "stock", "flow");
    const arrow = edge("info", "source", "inflow");

    expect(canApplyRemoteEdge(arrow, nodes, [flow])).toBe(true);
    expect(canApplyRemoteEdge(arrow, nodes, [])).toBe(false);
    expect(canApplyRemoteEdge(edge("other-flow", "source", "inflow", "flow"), nodes, [flow])).toBe(false);
  });

  it("removes information arrows when a flow is deleted remotely", () => {
    const edges = [edge("flow", "cloud", "stock", "flow"), edge("information", "rate", "flow")];
    expect(applyRemoteEdgeDeletion(edges, ["flow"])).toEqual([]);
  });

  it("removes incident flows and arrows into those flows when a node is deleted remotely", () => {
    const nodes = [node("cloud"), node("stock"), node("rate")];
    const edges = [edge("flow", "cloud", "stock", "flow"), edge("information", "rate", "flow")];
    expect(applyRemoteNodeDeletion(nodes, edges, ["cloud"])).toEqual({
      nodes: [node("stock"), node("rate")],
      edges: [],
    });
  });
});
