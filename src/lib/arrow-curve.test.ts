import { describe, expect, it } from "vitest";
import { arrowWithClearance, curveAfterDrag, polarityAnchor } from "./arrow-curve";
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

describe("polarity sign placement (beside the arrowhead, as in Vensim)", () => {
  it("puts a straight left-to-right arrow's sign just behind the tip and above it", () => {
    // Tip is 12 px short of the target at (88, 0); the sign sits 10 px back and 13 px above.
    const anchor = polarityAnchor({ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 });
    expect(anchor.x).toBeCloseTo(78, 3);
    expect(anchor.y).toBeCloseTo(-13, 3);
  });

  it("uses the left of travel for straight arrows in any direction", () => {
    const down = polarityAnchor({ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 0, y: 100 });
    expect(down.x).toBeCloseTo(13, 3); // heading down (screen), left of travel is +x
    const back = polarityAnchor({ x: 100, y: 0 }, { x: 50, y: 0 }, { x: 0, y: 0 });
    expect(back.y).toBeCloseTo(13, 3); // right-to-left arrows get the sign below
  });

  it("puts a curved arrow's sign on the outside of the bend, near the head", () => {
    const below = polarityAnchor({ x: 0, y: 0 }, { x: 50, y: 80 }, { x: 100, y: 0 });
    const above = polarityAnchor({ x: 0, y: 0 }, { x: 50, y: -80 }, { x: 100, y: 0 });
    // Both stay within ~25 px of the target, unlike the old midpoint label at x = 50.
    expect(Math.hypot(below.x - 100, below.y)).toBeLessThan(30);
    expect(Math.hypot(above.x - 100, above.y)).toBeLessThan(30);
    // The arrow bulging down arrives heading up-right; its outer side is to the lower right of the shaft.
    const tip = arrowWithClearance({ x: 0, y: 0 }, { x: 50, y: 80 }, { x: 100, y: 0 }).end;
    const travel = { x: 100 - 50, y: 0 - 80 };
    const cross = travel.x * (below.y - tip.y) - travel.y * (below.x - tip.x);
    expect(cross).toBeGreaterThan(0);
    // Mirroring the bend mirrors the sign.
    expect(above.x).toBeCloseTo(below.x, 6);
    expect(above.y).toBeCloseTo(-below.y, 6);
  });

  it("stays finite for degenerate arrows", () => {
    const anchor = polarityAnchor({ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 5 });
    expect(Number.isFinite(anchor.x) && Number.isFinite(anchor.y)).toBe(true);
  });
});
