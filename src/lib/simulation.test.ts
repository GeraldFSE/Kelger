import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { simulateModel } from "@/lib/simulation";

const inventory: GraphNode = { id: "inventory", label: "Inventory", kind: "stock", x: 0, y: 0, detail: "", initialValue: 100 };
const supplier: GraphNode = { id: "supplier", label: "Supplier", kind: "cloud", x: 0, y: 0, detail: "" };
const customers: GraphNode = { id: "customers", label: "Customers", kind: "cloud", x: 0, y: 0, detail: "" };
const demand: GraphNode = { id: "demand", label: "Demand", kind: "variable", x: 0, y: 0, detail: "" };
const orders: GraphNode = { id: "orders", label: "Orders", kind: "variable", x: 0, y: 0, detail: "" };

describe("simulateModel", () => {
  it("reports the missing stock when the model is empty", () => {
    const result = simulateModel([], []);

    expect(result.points).toEqual([]);
    expect(result.errors).toContain("Add at least one stock before running an SFD simulation.");
  });

  it("accumulates a constant inflow with Euler steps", () => {
    const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", equation: "10" }];
    const result = simulateModel([inventory, supplier], edges, 4, 1);

    expect(result.errors).toEqual([]);
    expect(result.mode).toBe("sfd");
    expect(result.series.find((series) => series.id === "inventory")?.values).toEqual([100, 110, 120, 130, 140]);
    expect(result.netChange).toBe(40);
    expect(result.points[1].activeEdgeIds).toEqual(["deliveries"]);
  });

  it("replays a CLD qualitatively through signed causal links", () => {
    const edges: GraphEdge[] = [
      { id: "demand-orders", from: "demand", to: "orders", polarity: "+" },
      { id: "orders-demand", from: "orders", to: "demand", polarity: "-" },
    ];
    const result = simulateModel([demand, orders], edges, 3, 1);

    expect(result.mode).toBe("cld");
    expect(result.errors).toEqual([]);
    expect(result.series).toEqual([]);
    expect(result.points).toHaveLength(4);
    expect(result.points[0].activeEdgeIds).toEqual(["demand-orders"]);
    expect(result.points[1].activeEdgeIds).toEqual(["orders-demand"]);
    expect(result.warnings[0]).toContain("qualitative");
  });

  it("requires polarity before a CLD can be replayed", () => {
    const edges: GraphEdge[] = [{ id: "demand-orders", from: "demand", to: "orders" }];
    const result = simulateModel([demand, orders], edges);

    expect(result.mode).toBe("cld");
    expect(result.points).toEqual([]);
    expect(result.errors[0]).toContain("needs a + or - polarity");
  });

  it("subtracts an outflow with unmodified Euler accounting", () => {
    const edges: GraphEdge[] = [{ id: "sales", from: "inventory", to: "customers", kind: "flow", label: "Sales", equation: "60" }];
    const result = simulateModel([inventory, customers], edges, 3, 1);

    expect(result.series.find((series) => series.id === "inventory")?.values).toEqual([100, 40, -20, -80]);
  });

  it("reports a validation error instead of inventing a trend", () => {
    const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries" }];
    const result = simulateModel([inventory, supplier], edges);

    expect(result.points).toEqual([]);
    expect(result.errors).toContain("Deliveries needs a rate equation, such as 10 or demand * 0.2.");
  });

  it("applies a global delay deterministically", () => {
    const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", equation: "10" }];
    const result = simulateModel([inventory, supplier], edges, 4, 1, { delay: 2 });

    expect(result.series.find((series) => series.id === "inventory")?.values).toEqual([100, 100, 100, 110, 120]);
    expect(result.warnings).toContain("Flow effects are delayed by 2 time units.");
  });

  it("starts the run at the configured initial time", () => {
    const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", equation: "10" }];
    const result = simulateModel([inventory, supplier], edges, 2, 0.5, { startTime: 10 });

    expect(result.points.map((point) => point.time)).toEqual([10, 10.5, 11]);
  });
});
