import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode } from "./demo-model";
import { createSessionFile, parseSessionFile } from "./session-file";
import { diagnoseModel } from "./model-diagnostics";
import { missingArrowIssues } from "./equation-arrows";
import { variableCauses, flowCauses } from "./equation-causes";
import { applyRemoteEdgeDeletion, applyRemoteNodeDeletion } from "./collaboration-operations";
import { simulate } from "./simulation";
import { modelSummary } from "./guide-prompt";

const node = (id: string, kind: GraphNode["kind"], equation?: string): GraphNode => ({ id, kind, label: id, x: 100, y: 100, detail: "", initialValue: 100, equation });
const nodes = [node("NEW_NURSES", "stock"), node("outside", "cloud"), node("total_quit_rate", "variable", "new_nurses_quit_rate"), node("loop", "loop")];
const edges: GraphEdge[] = [
  { id: "new_nurses_quit_rate", label: "new nurses quit rate", kind: "flow", from: "NEW_NURSES", to: "outside", equation: "NEW_NURSES / 10" },
  { id: "new_nurses_hire_rate", label: "new nurses hire rate", kind: "flow", from: "outside", to: "NEW_NURSES", equation: "total_quit_rate" },
  { id: "quit-total", from: "new_nurses_quit_rate", to: "total_quit_rate", polarity: "+", curve: 40 },
  { id: "total-hire", from: "total_quit_rate", to: "new_nurses_hire_rate", polarity: "+" },
  { id: "stock-quit", from: "NEW_NURSES", to: "new_nurses_quit_rate", polarity: "+" },
];

describe("information supplied by flow edges", () => {
  it("round-trips flow sources with version 1, including arrows before flows", () => {
    const file = createSessionFile("p", "Nurses", nodes, [...edges].reverse());
    expect(file.version).toBe(1);
    const parsed = parseSessionFile(JSON.parse(JSON.stringify(file)));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value.edges).toEqual([...edges].reverse());
    expect(parseSessionFile({ nodes, edges: edges.filter((edge) => edge.id !== "quit-total") }).ok).toBe(true);
  });
  it.each([
    { id: "bad", from: "new_nurses_quit_rate", to: "new_nurses_hire_rate", kind: "flow" },
    { id: "bad", from: "new_nurses_quit_rate", to: "NEW_NURSES", kind: "flow" },
    { id: "bad", from: "new_nurses_quit_rate", to: "new_nurses_quit_rate" },
    { id: "bad", from: "new_nurses_quit_rate", to: "total_quit_rate" },
    { id: "bad", from: "missing", to: "total_quit_rate" },
  ])("rejects invalid source connections: %j", (bad) => {
    expect(parseSessionFile({ nodes, edges: [...edges, bad] }).ok).toBe(false);
  });
  it("accepts flow-to-flow causal arrows and lists the source as points here", () => {
    const arrow: GraphEdge = { id: "rate-rate", from: edges[0].id, to: edges[1].id };
    expect(parseSessionFile({ nodes, edges: [...edges, arrow] }).ok).toBe(true);
    expect(flowCauses(edges[1], nodes, [...edges, arrow])).toContainEqual({ id: edges[0].id, label: edges[0].label, role: "input" });
    expect(variableCauses(nodes[2], nodes, edges)).toEqual([{ id: edges[0].id, label: edges[0].label, role: "input" }]);
  });
  it("detects the NURSES loop and counts flow sources as connected and signed", () => {
    expect(diagnoseModel(nodes, edges).filter((issue) => ["edge_missing_node", "node_disconnected", "loop_without_cycle", "equation_missing_arrow"].includes(issue.code))).toEqual([]);
    expect(modelSummary(nodes, edges)).toContain("closed loop");
    const unsigned = edges.map((edge) => edge.id === "quit-total" ? { ...edge, polarity: undefined } : edge);
    expect(diagnoseModel(nodes, unsigned).find((issue) => issue.code === "causal_missing_polarity")).toMatchObject({ nodeIds: ["total_quit_rate"], linkIds: ["quit-total", "new_nurses_quit_rate"] });
  });
  it("reports a missing flow information arrow with edge highlight IDs", () => {
    expect(missingArrowIssues(nodes, edges)).toEqual([]);
    expect(missingArrowIssues(nodes, edges.filter((edge) => edge.id !== "quit-total"))).toEqual([expect.objectContaining({ nodeIds: ["total_quit_rate"], linkIds: ["new_nurses_quit_rate"] })]);
  });
  it("deletes outgoing arrows with a flow or its endpoint", () => {
    expect(applyRemoteEdgeDeletion(edges, [edges[0].id]).map((edge) => edge.id)).toEqual(["new_nurses_hire_rate", "total-hire"]);
    expect(applyRemoteNodeDeletion(nodes, edges, ["outside"]).edges).toEqual([]);
  });
  it("information links do not change integration or equation evaluation", () => {
    const settings = { initialTime: 0, finalTime: 3, timeStep: 1, savePer: 1, timeUnit: "day" as const };
    const before = simulate(nodes, edges.filter((edge) => edge.kind === "flow"), settings);
    const after = simulate(nodes, edges, settings);
    expect(after.errors).toEqual([]);
    expect(after.points).toEqual(before.points);
  });
});
