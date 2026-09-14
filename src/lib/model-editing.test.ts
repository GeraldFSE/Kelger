import { describe, expect, it } from "vitest";
import { changedFields, changedNodePositions } from "./model-editing";
import { cloudOperation } from "./cloud-operation";
import type { GraphNode } from "./demo-model";

const node = (id: string): GraphNode => ({ id, label: "Stock", kind: "stock", detail: "", x: 500, y: 500 });
describe("efficient model edits", () => {
  it("drops no-op, missing and nonfinite moves and retains the last valid move", () => {
    expect(changedNodePositions([node("a"), node("b")], [
      { nodeId: "a", position: { x: 600, y: 600 } },
      { nodeId: "a", position: { x: 700, y: 700 } },
      { nodeId: "a", position: { x: NaN, y: 700 } },
      { nodeId: "b", position: { x: 500, y: 500 } },
      { nodeId: "missing", position: { x: 700, y: 700 } },
    ])).toEqual([{ nodeId: "a", position: { x: 700, y: 700 } }]);
  });
  it("omits a move which returns to its starting position", () => {
    expect(changedNodePositions([node("a")], [
      { nodeId: "a", position: { x: 600, y: 600 } },
      { nodeId: "a", position: { x: 500, y: 500 } },
    ])).toEqual([]);
  });
  it("handles a large selection without mutating the source graph", () => {
    const nodes = Array.from({ length: 10000 }, (_, i) => node(String(i)));
    const moved = changedNodePositions(nodes, nodes.map(n => ({ nodeId: n.id, position: { x: 600, y: 600 } })));
    expect(moved).toHaveLength(10000);
    expect(nodes.every(n => n.x === 500 && n.y === 500)).toBe(true);
  });
  it("sends only changed fields, preserving optional-field clears", () => {
    const current = { ...node("a"), equation: "10" };
    const patch = changedFields<GraphNode>(current, { label: "Stock", equation: undefined, units: "people" });
    expect(patch).toEqual({ equation: undefined, units: "people" });
    expect(cloudOperation({ nodePatch: patch })).toEqual({ nodePatch: { equation: null, units: "people" } });
    expect(changedFields(current, { label: "Stock" })).toEqual({});
  });
});
