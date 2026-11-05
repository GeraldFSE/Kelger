import { describe, expect, it } from "vitest";

import { equationCauses, flowCauses, variableCauses, stockCauses, structuralNetFlow, missingEquationInputs, type Cause } from "@/lib/equation-causes";
import { inventoryTaskEdges, inventoryTaskNodes } from "@/lib/inventory-task-model";
import { BUILTIN_SHADOW_TARGETS, createShadowNode } from "@/lib/shadow-variables";
import { normalizeIdentifier } from "@/lib/sim-model";

const inventory = inventoryTaskNodes.find((node) => node.id === "inventory")!;

describe("missing connected inputs", () => {
  const factor: Cause = { id: "factor", label: "Recovery Factor", role: "input" };
  const population: Cause = { id: "population", label: "Primary Cancer Population", role: "input" };
  const causes = [factor, population];
  it("flags only inputs absent from the equation, including an empty draft", () => {
    expect(missingEquationInputs("Recovery Factor", causes)).toEqual([population]);
    expect(missingEquationInputs("", causes)).toEqual(causes);
    expect(missingEquationInputs("RECOVERY_FACTOR * population", causes)).toEqual([]);
    expect(missingEquationInputs("Recovery Factor Extra", causes)).toEqual(causes);
  });
  it("reads nested references and does not confuse function names with inputs", () => {
    expect(missingEquationInputs("MAX(Recovery Factor, 0) * Primary Cancer Population", causes)).toEqual([]);
    expect(missingEquationInputs("MAX(1, 2)", [{ id: "max", label: "MAX", role: "input" }])).toHaveLength(1);
  });
  it("does not flag structural stock roles or infer missing inputs from unfinished syntax", () => {
    expect(missingEquationInputs("0", [{ ...population, role: "stock" }])).toEqual([]);
    expect(missingEquationInputs("Recovery Factor *", causes)).toEqual([]);
  });
});

describe("equation causes", () => {
  it.each(BUILTIN_SHADOW_TARGETS)("offers connected hidden $label as a selectable input for variables and rates", (builtin) => {
    const shadow = createShadowNode({ ...builtin, kind: "builtin" }, { x: 0, y: 0 }, "hidden");
    const copy = { ...shadow, id: "hidden-copy" };
    const variable = { ...inventory, id: "target", kind: "variable" as const, equation: builtin.label };
    const flow = { id: "rate", kind: "flow" as const, from: "source", to: "stock", equation: builtin.label };
    const nodes = [shadow, copy, variable];
    const input = { id: builtin.id, label: builtin.label, role: "input" };
    const arrows = (to: string) => [
      { id: "first", from: shadow.id, to },
      { id: "second", from: copy.id, to },
    ];
    expect(variableCauses(variable, nodes, arrows(variable.id))).toEqual([input]);
    expect(flowCauses(flow, nodes, [flow, ...arrows(flow.id)])).toEqual([input]);
    // The editor inserts the canonical label, never the shadow ID or angle brackets.
    expect(normalizeIdentifier(input.label)).toBe(builtin.label.toLowerCase().replaceAll(" ", "_"));
    expect(variableCauses(variable, nodes, [])).toEqual([]);
  });

  it("keeps orphaned hidden variables out of selectable inputs", () => {
    const target = { ...inventory, id: "target", kind: "variable" as const, equation: "1" };
    const orphan = createShadowNode({ id: "gone", label: "Gone", kind: "variable" }, { x: 0, y: 0 }, "hidden");
    expect(variableCauses(target, [target, orphan], [{ id: "arrow", from: orphan.id, to: target.id }])).toEqual([]);
  });

  it("lists the elements an equation reads, by label, skipping builtins and unknowns marked", () => {
    expect(equationCauses("MIN(Customer_demand, Inventory / TIME_STEP)", inventoryTaskNodes, inventoryTaskEdges)).toEqual([
      { id: "customer-demand", label: "Customer demand", role: "reference" },
      { id: "inventory", label: "Inventory", role: "reference" },
    ]);
    expect(equationCauses("Deliveries - nope", inventoryTaskNodes, inventoryTaskEdges)).toEqual([
      { id: "deliveries", label: "Deliveries", role: "reference" },
      { id: null, label: "nope", role: "unknown" },
    ]);
    expect(equationCauses("2000", inventoryTaskNodes, inventoryTaskEdges)).toEqual([]);
    expect(equationCauses("1 +", inventoryTaskNodes, inventoryTaskEdges)).toEqual([]);
  });

  it("describes a stock by itself, its inflows and outflows, and its INTEG equation's other references", () => {
    expect(structuralNetFlow(inventory, inventoryTaskNodes, inventoryTaskEdges)).toBe("deliveries - sales");
    expect(stockCauses(inventory, inventoryTaskNodes, inventoryTaskEdges)).toEqual([
      { id: "inventory", label: "Inventory", role: "stock" },
      { id: "deliveries", label: "Deliveries", role: "inflow" },
      { id: "sales", label: "Sales", role: "outflow" },
    ]);
    const withEquation = { ...inventory, equation: "Deliveries - Sales - Base_demand" };
    expect(stockCauses(withEquation, inventoryTaskNodes, inventoryTaskEdges).at(-1)).toEqual({ id: "base-demand", label: "Base demand", role: "reference" });
    expect(structuralNetFlow({ ...inventory, id: "lonely" }, inventoryTaskNodes, inventoryTaskEdges)).toBe("");
  });
});

describe("variable causes", () => {
  it("lists the nodes pointing into a variable, then other equation references", async () => {
    const { variableCauses } = await import("@/lib/equation-causes");
    const orderRate = inventoryTaskNodes.find((node) => node.id === "order-rate")!;
    const causes = variableCauses(orderRate, inventoryTaskNodes, inventoryTaskEdges);
    expect(causes.some((cause) => cause.id === "order-rate")).toBe(false);
    expect(causes.filter((cause) => cause.role === "input").map((cause) => cause.id)).toEqual(["customer-demand", "target-inventory", "inventory", "adjustment-time"]);
    // Everything the equation reads is already pointed in by an arrow, so nothing is added as a plain reference.
    expect(causes.filter((cause) => cause.role === "reference")).toEqual([]);
    const lonely = variableCauses(inventoryTaskNodes.find((node) => node.id === "base-demand")!, inventoryTaskNodes, inventoryTaskEdges);
    expect(lonely).toEqual([]);
  });
});

describe("flow causes", () => {
  it("lists the nodes pointing into the flow, then other rate-equation references", async () => {
    const { flowCauses } = await import("@/lib/equation-causes");
    const deliveries = inventoryTaskEdges.find((edge) => edge.id === "deliveries")!;
    const edges = [...inventoryTaskEdges, { id: "delay-into-flow", from: "delivery-delay", to: "deliveries", polarity: "-" as const }];
    const causes = flowCauses(deliveries, inventoryTaskNodes, edges);
    expect(causes.map((cause) => [cause.id, cause.role])).toEqual([["delivery-delay", "input"], ["order-rate", "reference"]]);
    expect(causes.some((cause) => cause.id === "deliveries")).toBe(false);
  });
});
