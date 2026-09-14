import { describe, expect, it } from "vitest";

import type { GraphNode } from "@/lib/demo-model";
import { checkLeak } from "@/lib/guide-leak";
import { inventoryLeakPatterns } from "@/lib/task-keys/inventory-v1";

function node(id: string, label: string, kind: GraphNode["kind"]): GraphNode {
  return { id, label, kind, x: 0, y: 0, detail: "" };
}

const leaks = inventoryLeakPatterns([
  node("inventory", "Inventory", "stock"),
  node("orders", "Order rate", "variable"),
  node("target", "Target inventory", "variable"),
  node("delay", "Delivery delay", "variable"),
]);

const reason = (message: string, patterns: ReturnType<typeof inventoryLeakPatterns> | null = leaks) => {
  const result = checkLeak(message, patterns ?? undefined);
  return result.ok ? "ok" : result.reason;
};

describe("checkLeak accepts ordinary guidance", () => {
  it("passes pointers, hints, imperatives, and concept answers", () => {
    expect(reason("Look at Inventory and check whether anything drains it over time.")).toBe("ok");
    expect(reason("Order rate is fixed right now, so it cannot react when the stock drifts; think about what it should respond to.")).toBe("ok");
    expect(reason("Add an outflow from Inventory to Customers so stock can leave the system.")).toBe("ok");
    expect(reason("A balancing loop pushes a system back toward a goal, like a thermostat and room temperature.")).toBe("ok");
    expect(reason("The delay of 3 days means orders arrive later than expected.")).toBe("ok");
  });

  it("does not mistake an equals sign or a slash in prose for a formula", () => {
    expect(reason("Ask whether Order rate = a constant makes sense for a changing stock.")).toBe("ok");
    expect(reason("Order rate is fixed at 10 right now, so it never reacts.")).toBe("ok");
    expect(reason("Decide whether the outflow and/or the inflow should depend on Inventory.")).toBe("ok");
    expect(reason("This is a stock-and-flow model, so look at what feeds the stock.")).toBe("ok");
  });

  it("passes everything except task patterns when no task key is supplied", () => {
    expect(reason("Connect Inventory to Order rate so the loop closes.", null)).toBe("ok");
  });
});

describe("checkLeak rejects answer hand-overs", () => {
  it("rejects a written-out equation", () => {
    expect(reason("Try Order rate = gap / Delivery delay.")).toBe("equation_literal");
    expect(reason("Set Deliveries to Inventory * 0.2 each step.")).toBe("equation_literal");
    expect(reason("Use Order rate = (200 - Inventory) / 3 for the adjustment.")).toBe("equation_literal");
    expect(reason("Make Sales equal Inventory / 5 each day.")).toBe("equation_literal");
  });

  it("rejects numbered or bulleted step lists", () => {
    expect(reason("1. Add a stock\n2. Add an inflow\n3. Add an outflow")).toBe("multi_step");
    expect(reason("- add Inventory\n- connect Deliveries")).toBe("multi_step");
  });

  it("rejects the task key's required links and equation shapes", () => {
    expect(reason("Connect Inventory to Order rate so the loop closes.")).toBe("task_key_link");
    expect(reason("Draw an arrow from Target inventory to Order rate.")).toBe("task_key_link");
    expect(reason("Add a link between Inventory and Order rate.")).toBe("task_key_link");
    // Describing the relationship without the drawing instruction is a hint, not a hand-over.
    expect(reason("Order rate does not react to Inventory yet; think about what information it should respond to.")).toBe("ok");
    expect(reason("Use the gap between target inventory minus inventory divided by the delay.")).toBe("task_key_equation");
  });

  it("only applies link pairs whose labels both exist in the model", () => {
    const partial = inventoryLeakPatterns([node("inventory", "Inventory", "stock"), node("delay", "Delivery delay", "variable")]);
    expect(partial.forbiddenLinkPairs).toEqual([]);
    expect(reason("Connect Inventory to Order rate.", partial)).toBe("ok");
  });
});
