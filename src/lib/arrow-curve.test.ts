import { describe, expect, it } from "vitest";
import { arrowWithClearance, curveAfterDrag } from "./arrow-curve";
import { cloudOperation } from "./cloud-operation";
import { createSessionFile, parseSessionFile } from "./session-file";
import type { GraphEdge, GraphNode } from "./demo-model";

describe("arrow curvature", () => {
  it.each([0, 100, -100, 400, -400])("leaves visible clearance at the target with bend %s", (bend) => {
    const { end } = arrowWithClearance({ x: 0, y: 0 }, { x: 50, y: bend }, { x: 100, y: 0 });
    expect(Math.hypot(end.x - 100, end.y)).toBeCloseTo(12, 3);
  });
  it("keeps short and coincident arrows finite without reversing them", () => {
    const { end } = arrowWithClearance({ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 6, y: 0 });
    expect(end.x).toBeCloseTo(4, 3);
    expect(arrowWithClearance({ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 1 }).end).toEqual({ x: 1, y: 1 });
  });
  it("bends both ways without jumping when grabbed off-centre", () => {
    const start = { x: 11, y: 25 };
    expect(curveAfterDrag(60, start, start, { x: 1, y: 0 })).toBe(60);
    expect(curveAfterDrag(60, start, { x: 41, y: 25 }, { x: 1, y: 0 })).toBe(120);
    expect(curveAfterDrag(60, start, { x: -49, y: 25 }, { x: 1, y: 0 })).toBe(-60);
  });
  it("ignores movement along the arrow and bounds large bends", () => {
    expect(curveAfterDrag(20, { x: 0, y: 0 }, { x: 0, y: 100 }, { x: 1, y: 0 })).toBe(20);
    expect(curveAfterDrag(0, { x: 0, y: 0 }, { x: 900, y: 0 }, { x: 1, y: 0 })).toBe(400);
  });
  it("preserves curves for arrows into flows across JSON save and import", () => {
    const nodes: GraphNode[] = ["stock", "input", "sink"].map((id) => ({ id, label: id, kind: id === "stock" ? "stock" : "variable", x: 0, y: 0, detail: "" }));
    const edges: GraphEdge[] = [{ id: "rate", kind: "flow", from: "stock", to: "sink" }, { id: "arrow", from: "input", to: "rate", curve: -140 }];
    const restored = parseSessionFile(JSON.parse(JSON.stringify(createSessionFile("test", "Curves", nodes, edges))));
    expect(restored.ok).toBe(true);
    if (restored.ok) expect(restored.value.edges.find((edge) => edge.id === "arrow")?.curve).toBe(-140);
  });
  it("includes curve changes and explicit straightening in cloud operations", () => {
    expect(JSON.parse(JSON.stringify(cloudOperation({ edgePatch: { curve: 120 } })))).toEqual({ edgePatch: { curve: 120 } });
    expect(JSON.parse(JSON.stringify(cloudOperation({ edgePatch: { curve: undefined } })))).toEqual({ edgePatch: { curve: null } });
  });
});
