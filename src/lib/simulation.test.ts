import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { simulateModel } from "@/lib/simulation";

const inventory: GraphNode = { id: "inventory", label: "Inventory", kind: "stock", x: 0, y: 0, detail: "", initialValue: 100 };
const supplier: GraphNode = { id: "supplier", label: "Supplier", kind: "cloud", x: 0, y: 0, detail: "" };
const customers: GraphNode = { id: "customers", label: "Customers", kind: "cloud", x: 0, y: 0, detail: "" };

describe("simulateModel", () => {
  it("accumulates a constant inflow with Euler steps", () => {
    const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", equation: "10" }];
    const result = simulateModel([inventory, supplier], edges, 4, 1);

    expect(result.errors).toEqual([]);
    expect(result.series.find((series) => series.id === "inventory")?.values).toEqual([100, 110, 120, 130, 140]);
    expect(result.netChange).toBe(40);
  });

  it("subtracts an outflow and never lets a stock go negative", () => {
    const edges: GraphEdge[] = [{ id: "sales", from: "inventory", to: "customers", kind: "flow", label: "Sales", equation: "60" }];
    const result = simulateModel([inventory, customers], edges, 3, 1);

    expect(result.series.find((series) => series.id === "inventory")?.values).toEqual([100, 40, 0, 0]);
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
});
