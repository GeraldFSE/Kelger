import { describe, expect, it } from "vitest";

import { equationCauses, stockCauses, structuralNetFlow } from "@/lib/equation-causes";
import { inventoryTaskEdges, inventoryTaskNodes } from "@/lib/inventory-task-model";

const inventory = inventoryTaskNodes.find((node) => node.id === "inventory")!;

describe("equation causes", () => {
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
  it("lists the variable itself, the nodes pointing into it, then other equation references", async () => {
    const { variableCauses } = await import("@/lib/equation-causes");
    const orderRate = inventoryTaskNodes.find((node) => node.id === "order-rate")!;
    const causes = variableCauses(orderRate, inventoryTaskNodes, inventoryTaskEdges);
    expect(causes[0]).toEqual({ id: "order-rate", label: "Order rate", role: "self" });
    expect(causes.filter((cause) => cause.role === "input").map((cause) => cause.id)).toEqual(["customer-demand", "target-inventory", "inventory", "adjustment-time"]);
    // Everything the equation reads is already pointed in by an arrow, so nothing is added as a plain reference.
    expect(causes.filter((cause) => cause.role === "reference")).toEqual([]);
    const lonely = variableCauses(inventoryTaskNodes.find((node) => node.id === "base-demand")!, inventoryTaskNodes, inventoryTaskEdges);
    expect(lonely).toEqual([{ id: "base-demand", label: "Base demand", role: "self" }]);
  });
});
