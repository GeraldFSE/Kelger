import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { diagnoseModel, inferDiagramMode, issuesPanelOrder, normalizeDiagnostics, simulationErrorDiagnostics, sortDiagnostics, type Diagnostic } from "@/lib/model-diagnostics";
import { checkExpression } from "@/lib/simulation";

function node(id: string, kind: GraphNode["kind"], extra: Partial<GraphNode> = {}): GraphNode {
  return { id, label: id.replace(/-/g, " "), kind, x: 0, y: 0, detail: "", ...extra };
}

const codes = (nodes: GraphNode[], edges: GraphEdge[]) => diagnoseModel(nodes, edges).map((diagnostic) => diagnostic.code);
const find = (nodes: GraphNode[], edges: GraphEdge[], code: string) => diagnoseModel(nodes, edges).find((diagnostic) => diagnostic.code === code);

describe("checkExpression", () => {
  it("collects references and ignores function names and builtins", () => {
    // Multi-word labels are referenced with underscores; the tokenizer does not join words.
    const check = checkExpression("MAX(0, (Target_inventory - Inventory) / TIME)", ["Target inventory", "Inventory"]);
    expect(check).toEqual({ ok: true, references: ["target_inventory", "inventory"] });
  });

  it("reports unknown references and syntax errors separately", () => {
    expect(checkExpression("demand * 2", [])).toMatchObject({ ok: false, unknownReferences: ["demand"] });
    expect(checkExpression("demand * ", ["demand"])).toMatchObject({ ok: false, unknownReferences: [] });
    expect(checkExpression("", [])).toMatchObject({ ok: false, error: "Expression is empty" });
  });

  it("does not treat runtime-only failures as syntax problems", () => {
    expect(checkExpression("demand / (demand - 1)", ["demand"]).ok).toBe(true);
  });
});

describe("diagnoseModel", () => {
  it("returns nothing for a complete stock-and-flow model", () => {
    const nodes = [node("inventory", "stock", { initialValue: 100 }), node("supplier", "cloud"), node("demand", "variable", { value: "10" })];
    const edges: GraphEdge[] = [
      { id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", equation: "demand" },
      { id: "demand-deliveries", from: "demand", to: "inventory", polarity: "+" },
    ];
    expect(diagnoseModel(nodes, edges)).toEqual([]);
  });

  it("flags a stock without an initial level and a flow without a rate", () => {
    const nodes = [node("inventory", "stock"), node("supplier", "cloud")];
    const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries" }];
    const result = diagnoseModel(nodes, edges);
    expect(result.map((diagnostic) => diagnostic.code)).toEqual(["stock_missing_initial", "flow_missing_equation"]);
    expect(result[0].nodeIds).toEqual(["inventory"]);
    expect(result[1].linkIds).toEqual(["deliveries"]);
  });

  it("names the element that references an unknown variable", () => {
    const nodes = [node("inventory", "stock", { initialValue: 5 }), node("supplier", "cloud")];
    const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", equation: "order_rate * 2" }];
    const diagnostic = find(nodes, edges, "equation_unknown_reference");
    expect(diagnostic?.message).toContain("Deliveries refers to “order_rate”");
    expect(diagnostic?.linkIds).toEqual(["deliveries"]);
  });

  it("reports invalid equations on variables", () => {
    const nodes = [node("inventory", "stock", { initialValue: 5 }), node("demand", "variable", { equation: "10 +" })];
    expect(find(nodes, [], "equation_invalid")?.nodeIds).toEqual(["demand"]);
  });

  it("warns about disconnected nodes and stocks without flows", () => {
    const nodes = [node("inventory", "stock", { initialValue: 5 }), node("demand", "variable", { value: "3" })];
    expect(codes(nodes, [])).toEqual(expect.arrayContaining(["node_disconnected", "stock_no_flows"]));
    expect(codes([node("inventory", "stock", { initialValue: 5 })], [])).not.toContain("node_disconnected");
  });

  it("rejects a flow that does not touch a stock", () => {
    const nodes = [node("a", "cloud"), node("b", "cloud")];
    const edges: GraphEdge[] = [{ id: "ab", from: "a", to: "b", kind: "flow", label: "Move", equation: "1" }];
    expect(find(nodes, edges, "flow_invalid_endpoints")).toMatchObject({ severity: "error", nodeIds: ["a", "b"], linkIds: ["ab"] });
  });

  it("notes causal arrows with no polarity but not physical flow connections", () => {
    const nodes = [node("demand", "variable", { value: "1" }), node("orders", "variable", { value: "1" }), node("inventory", "stock", { initialValue: 1 }), node("deliveries", "flow", { equation: "1" })];
    const edges: GraphEdge[] = [
      { id: "demand-orders", from: "demand", to: "orders" },
      { id: "deliveries-inventory", from: "deliveries", to: "inventory" },
    ];
    const result = diagnoseModel(nodes, edges);
    expect(result.filter((diagnostic) => diagnostic.code === "causal_missing_polarity").map((diagnostic) => diagnostic.linkIds)).toEqual([["demand-orders"]]);
  });

  it("detects an algebraic loop between equations only when a stock exists", () => {
    const nodes = [node("a", "variable", { equation: "b" }), node("b", "variable", { equation: "a" })];
    const edges: GraphEdge[] = [
      { id: "ab", from: "a", to: "b", polarity: "+" },
      { id: "ba", from: "b", to: "a", polarity: "+" },
    ];
    expect(codes(nodes, edges)).not.toContain("algebraic_cycle");
    const withStock = [...nodes, node("inventory", "stock", { initialValue: 1 })];
    const cycle = find(withStock, edges, "algebraic_cycle");
    expect(cycle?.severity).toBe("error");
    expect(new Set(cycle?.nodeIds)).toEqual(new Set(["a", "b"]));
    expect(new Set(cycle?.linkIds)).toEqual(new Set(["ab", "ba"]));
  });

  it("warns when a delay is defined but never used", () => {
    const nodes = [node("inventory", "stock", { initialValue: 1 }), node("delivery-delay", "variable", { value: "3" }), node("supplier", "cloud")];
    const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", equation: "10" }];
    expect(find(nodes, edges, "delay_unused")?.nodeIds).toEqual(["delivery-delay"]);
    const used: GraphEdge[] = [{ ...edges[0], equation: "10 / delivery_delay" }];
    expect(codes(nodes, used)).not.toContain("delay_unused");
  });

  it("warns when a loop marker exists without a closed cycle", () => {
    const nodes = [node("a", "variable"), node("b", "variable"), node("loop-r", "loop")];
    const open: GraphEdge[] = [{ id: "ab", from: "a", to: "b", polarity: "+" }];
    expect(find(nodes, open, "loop_without_cycle")?.nodeIds).toEqual(["loop-r"]);
    const closed: GraphEdge[] = [...open, { id: "ba", from: "b", to: "a", polarity: "-" }];
    expect(codes(nodes, closed)).not.toContain("loop_without_cycle");
  });

  it("orders errors before warnings", () => {
    const nodes = [node("inventory", "stock"), node("demand", "variable", { value: "1" })];
    const severities = diagnoseModel(nodes, []).map((diagnostic) => diagnostic.severity);
    expect(severities).toEqual([...severities].sort());
  });
});

describe("normalizeDiagnostics", () => {
  it("keeps only well-formed entries and bounds their fields", () => {
    const result = normalizeDiagnostics([
      { code: "simulation_error", severity: "error", message: " boom ", nodeIds: ["a", 3, ""], linkIds: null },
      { code: "x", severity: "fatal", message: "no" },
      "junk",
    ]);
    expect(result).toEqual([{ code: "simulation_error", severity: "error", message: "boom", nodeIds: ["a"], linkIds: [] }]);
  });

  it("wraps simulation errors as diagnostics", () => {
    expect(simulationErrorDiagnostics(["Demand: Division by zero at time 3."])).toEqual([
      { code: "simulation_error", severity: "error", message: "Demand: Division by zero at time 3.", nodeIds: [], linkIds: [] },
    ]);
  });

  it("associates simulation errors with their model elements", () => {
    const nodes = [node("inventory", "stock", { initialValue: 10 }), node("supplier", "cloud")];
    const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", equation: "demand" }];
    expect(simulationErrorDiagnostics(["Deliveries: Unknown variable demand at time 0."], nodes, edges)[0]).toMatchObject({ linkIds: ["deliveries"], nodeIds: [] });
  });
});

describe("inferDiagramMode", () => {
  it("treats a model without stocks, flows, or clouds as a CLD", () => {
    expect(inferDiagramMode([node("a", "variable"), node("b", "variable")], [{ id: "ab", from: "a", to: "b", polarity: "+" }])).toBe("cld");
    expect(inferDiagramMode([node("a", "variable"), node("s", "stock")], [])).toBe("sfd");
    expect(inferDiagramMode([node("a", "variable"), node("c", "cloud")], [])).toBe("sfd");
    expect(inferDiagramMode([], [])).toBe("cld");
  });

  it("sorts tips after warnings and keeps them through normalization", () => {
    const sorted = sortDiagnostics([
      { code: "task:cld_ready_for_sfd", severity: "info", message: "tip", nodeIds: [], linkIds: [] },
      { code: "node_disconnected", severity: "warning", message: "w", nodeIds: [], linkIds: [] },
    ]);
    expect(sorted.map((diagnostic) => diagnostic.severity)).toEqual(["warning", "info"]);
    expect(normalizeDiagnostics([{ code: "x", severity: "info", message: "tip", nodeIds: [], linkIds: [] }])).toHaveLength(1);
  });

  it("puts task findings before specific structural ones and vague notes last within a severity", () => {
    const sorted = sortDiagnostics([
      { code: "node_disconnected", severity: "warning", message: "vague", nodeIds: [], linkIds: [] },
      { code: "causal_missing_polarity", severity: "warning", message: "specific", nodeIds: [], linkIds: [] },
      { code: "task:cld_missing_loop", severity: "warning", message: "task", nodeIds: [], linkIds: [] },
      { code: "stock_missing_initial", severity: "error", message: "error", nodeIds: [], linkIds: [] },
    ]);
    expect(sorted.map((diagnostic) => diagnostic.code)).toEqual(["stock_missing_initial", "task:cld_missing_loop", "causal_missing_polarity", "node_disconnected"]);
  });
});

describe("simulationIssueDiagnostics", () => {
  it("keeps the engine's element ids and drops warnings", async () => {
    const { simulationIssueDiagnostics } = await import("@/lib/model-diagnostics");
    const diagnostics = simulationIssueDiagnostics([
      { code: "division_by_zero", severity: "error", message: "Rate: Division by zero at time 0.", nodeIds: ["rate"], linkIds: [], variableId: "rate", equation: "1 / x", time: 0 },
      { code: "units_invalid", severity: "warning", message: "Rate: units are missing.", nodeIds: ["rate"], linkIds: [] },
    ]);
    expect(diagnostics).toEqual([{ code: "simulation_error", severity: "error", message: "Rate: Division by zero at time 0.", nodeIds: ["rate"], linkIds: [] }]);
  });
});

describe("arrows into flows", () => {
  it("treats an arrow ending on a flow as connected, closes loops through the flow's stock, and keeps the flow's causes equation-driven", async () => {
    const { diagnoseModel } = await import("@/lib/model-diagnostics");
    const { equationCauses } = await import("@/lib/equation-causes");
    const { parseSessionFile } = await import("@/lib/session-file");
    const nodes = [
      { id: "inv", label: "Inventory", kind: "stock" as const, x: 0, y: 0, detail: "", units: "units", initialValue: 100 },
      { id: "src", label: "Supplier", kind: "cloud" as const, x: 0, y: 0, detail: "" },
      { id: "orders", label: "Orders", kind: "variable" as const, x: 0, y: 0, detail: "", units: "units/day", equation: "(200 - Inventory) / 4" },
    ];
    const edges = [
      { id: "deliveries", from: "src", to: "inv", kind: "flow" as const, label: "Deliveries", units: "units/day", equation: "Orders" },
      { id: "inv-orders", from: "inv", to: "orders", polarity: "-" as const },
      { id: "orders-deliveries", from: "orders", to: "deliveries", polarity: "+" as const },
      { id: "loop", label: "B", kind: undefined, from: "", to: "" },
    ].slice(0, 3);
    const diagnostics = diagnoseModel(nodes, edges);
    expect(diagnostics.find((diagnostic) => diagnostic.code === "edge_missing_node")).toBeUndefined();
    expect(diagnostics.find((diagnostic) => diagnostic.code === "node_disconnected")).toBeUndefined();
    const withLoopMarker = diagnoseModel([...nodes, { id: "b", label: "B", kind: "loop" as const, x: 0, y: 0, detail: "" }], edges);
    expect(withLoopMarker.find((diagnostic) => diagnostic.code === "loop_without_cycle")).toBeUndefined();
    // The arrow itself is not a cause; only what the rate equation reads is.
    expect(equationCauses("Orders", nodes, edges).map((cause) => cause.label)).toEqual(["Orders"]);
    const file = parseSessionFile({ format: "utc2704-session", version: 1, sessionId: "s", title: "t", nodes, edges });
    expect(file.ok).toBe(true);
    const dangling = parseSessionFile({ format: "utc2704-session", version: 1, sessionId: "s", title: "t", nodes, edges: [{ id: "x", from: "orders", to: "nope" }] });
    expect(dangling.ok).toBe(false);
  });
});

describe("Issues panel order", () => {
  it("brings unit issues to the top (errors before notes) and keeps the rest in order", () => {
    const issue = (code: Diagnostic["code"], severity: Diagnostic["severity"], message: string): Diagnostic => ({ code, severity, message, nodeIds: [], linkIds: [] });
    const ordered = issuesPanelOrder([
      issue("algebraic_cycle", "error", "cycle"),
      issue("causal_missing_polarity", "warning", "polarity"),
      issue("units_invalid", "warning", "unit note A"),
      issue("node_disconnected", "warning", "disconnected"),
      issue("units_invalid", "error", "unit error"),
      issue("units_invalid", "warning", "unit note B"),
    ]);
    expect(ordered.map((diagnostic) => diagnostic.message)).toEqual(["unit error", "unit note A", "unit note B", "cycle", "polarity", "disconnected"]);
  });
});
