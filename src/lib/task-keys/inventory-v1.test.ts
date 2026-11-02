import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { diagnoseTask } from "@/lib/task-keys";
import { diagnoseInventoryCld, diagnoseInventoryTask } from "@/lib/task-keys/inventory-v1";

function node(id: string, label: string, kind: GraphNode["kind"]): GraphNode {
  return { id, label, kind, x: 0, y: 0, detail: "" };
}

const inventory = node("inv", "Inventory", "stock");
const supplier = node("sup", "Supplier", "cloud");
const customers = node("cus", "Customers", "cloud");
const orders = node("ord", "Order rate", "variable");
const delay = node("del", "Delivery delay", "variable");

describe("diagnoseInventoryTask", () => {
  it("follows a rate's outgoing information arrow through an adjustment loop", () => {
    const edges: GraphEdge[] = [
      { id: "deliveries", from: "sup", to: "inv", kind: "flow" },
      { id: "sales", from: "inv", to: "cus", kind: "flow" },
      { id: "inv-sales", from: "inv", to: "sales" },
      { id: "sales-orders", from: "sales", to: "ord" },
      { id: "orders-deliveries", from: "ord", to: "deliveries" },
    ];
    expect(diagnoseInventoryTask([inventory, supplier, customers, orders, delay], edges)).toEqual([]);
  });
  it("asks for an inventory stock first once the model is in stock-and-flow mode", () => {
    const result = diagnoseInventoryTask([node("x", "Demand", "variable"), node("c", "Customers", "cloud")], []);
    expect(result.map((diagnostic) => diagnostic.code)).toEqual(["task:missing_inventory_stock"]);
  });

  it("points at the missing inflow, outflow, loop and delay on a bare stock", () => {
    const result = diagnoseInventoryTask([inventory], []);
    expect(result.map((diagnostic) => diagnostic.code)).toEqual(["task:missing_inflow", "task:missing_outflow", "task:missing_adjustment_loop", "task:missing_delay"]);
    expect(result.every((diagnostic) => diagnostic.severity === "warning")).toBe(true);
    expect(result[0].nodeIds).toEqual(["inv"]);
  });

  it("is satisfied by a closed adjustment loop with a delay", () => {
    const edges: GraphEdge[] = [
      { id: "deliveries", from: "sup", to: "inv", kind: "flow", label: "Deliveries", equation: "Order rate" },
      { id: "sales", from: "inv", to: "cus", kind: "flow", label: "Sales", equation: "10" },
      { id: "inv-ord", from: "inv", to: "ord", polarity: "-" },
      { id: "ord-inv", from: "ord", to: "inv", polarity: "+" },
      { id: "del-ord", from: "del", to: "ord", polarity: "-" },
    ];
    expect(diagnoseInventoryTask([inventory, supplier, customers, orders, delay], edges)).toEqual([]);
  });

  it("names the order variable when the loop is open", () => {
    const edges: GraphEdge[] = [{ id: "inv-ord", from: "inv", to: "ord", polarity: "-" }];
    const loop = diagnoseInventoryTask([inventory, orders], edges).find((diagnostic) => diagnostic.code === "task:missing_adjustment_loop");
    expect(loop?.nodeIds).toEqual(["inv", "ord"]);
  });
});

describe("diagnoseTask", () => {
  it("routes by task version and ignores unknown versions", () => {
    expect(diagnoseTask("inventory-v1", [inventory], []).length).toBe(4);
    expect(diagnoseTask("other-task", [inventory], [])).toEqual([]);
    expect(diagnoseTask(undefined, [inventory], [])).toEqual([]);
  });
});

describe("diagnoseInventoryCld (no stocks yet)", () => {
  const invVar = node("inv", "Inventory", "variable");
  const ordVar = node("ord", "Orders", "variable");
  const demVar = node("dem", "Demand", "variable");
  const delVar = node("del", "Delivery delay", "variable");
  const codes = (nodes: GraphNode[], edges: GraphEdge[]) => diagnoseInventoryCld(nodes, edges).map((diagnostic) => diagnostic.code);

  it("routes a stock-free model to the CLD checks instead of asking for a stock", () => {
    const result = diagnoseInventoryTask([demVar, ordVar], [{ id: "d-o", from: "dem", to: "ord", polarity: "+" }, { id: "o-d", from: "ord", to: "dem", polarity: "+" }]);
    expect(result.map((diagnostic) => diagnostic.code)).not.toContain("task:missing_inventory_stock");
    expect(result.map((diagnostic) => diagnostic.code)).toContain("task:cld_missing_inventory");
  });

  it("asks for the key variables first", () => {
    expect(codes([node("x", "Something", "variable")], [])).toEqual(["task:cld_missing_inventory", "task:cld_missing_orders", "task:cld_missing_demand", "task:cld_missing_loop"]);
  });

  it("asks for a closed loop, then for inventory to be inside it", () => {
    const open: GraphEdge[] = [{ id: "i-o", from: "inv", to: "ord", polarity: "-" }];
    expect(codes([invVar, ordVar, demVar], open)).toEqual(["task:cld_missing_loop"]);
    const loopWithoutInventory: GraphEdge[] = [{ id: "d-o", from: "dem", to: "ord", polarity: "+" }, { id: "o-d", from: "ord", to: "dem", polarity: "-" }];
    expect(codes([invVar, ordVar, demVar], loopWithoutInventory)).toContain("task:cld_inventory_outside_loop");
  });

  it("waits for polarities, then asks for a balancing loop", () => {
    const unsigned: GraphEdge[] = [{ id: "i-o", from: "inv", to: "ord" }, { id: "o-i", from: "ord", to: "inv", polarity: "+" }];
    expect(codes([invVar, ordVar, demVar], unsigned)).toEqual([]);
    const reinforcing: GraphEdge[] = [{ id: "i-o", from: "inv", to: "ord", polarity: "+" }, { id: "o-i", from: "ord", to: "inv", polarity: "+" }];
    const result = diagnoseInventoryCld([invVar, ordVar, demVar], reinforcing);
    expect(result.map((diagnostic) => diagnostic.code)).toEqual(["task:cld_missing_balancing_loop"]);
    expect(result[0].linkIds).toEqual(["i-o", "o-i"]);
  });

  it("asks for the delay and finally offers the stock-and-flow tip", () => {
    const balancing: GraphEdge[] = [{ id: "i-o", from: "inv", to: "ord", polarity: "-" }, { id: "o-i", from: "ord", to: "inv", polarity: "+" }, { id: "d-i", from: "dem", to: "inv", polarity: "-" }];
    expect(codes([invVar, ordVar, demVar], balancing)).toEqual(["task:cld_missing_delay"]);
    const complete = diagnoseInventoryCld([invVar, ordVar, demVar, delVar], [...balancing, { id: "del-o", from: "del", to: "ord", polarity: "-" }]);
    expect(complete).toEqual([{ code: "task:cld_ready_for_sfd", severity: "info", message: "The causal loop is complete. You could now represent Inventory as a stock with an inflow and an outflow to simulate it.", nodeIds: ["inv"], linkIds: [] }]);
  });
});
