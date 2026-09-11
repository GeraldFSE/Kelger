import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { diagnoseTask } from "@/lib/task-keys";
import { diagnoseInventoryTask } from "@/lib/task-keys/inventory-v1";

function node(id: string, label: string, kind: GraphNode["kind"]): GraphNode {
  return { id, label, kind, x: 0, y: 0, detail: "" };
}

const inventory = node("inv", "Inventory", "stock");
const supplier = node("sup", "Supplier", "cloud");
const customers = node("cus", "Customers", "cloud");
const orders = node("ord", "Order rate", "variable");
const delay = node("del", "Delivery delay", "variable");

describe("diagnoseInventoryTask", () => {
  it("asks for an inventory stock first", () => {
    const result = diagnoseInventoryTask([node("x", "Demand", "variable")], []);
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
