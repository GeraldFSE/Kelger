import { describe, expect, it } from "vitest";
import { placeNodeInViewport } from "./node-placement";
import { CANVAS_HEIGHT, CANVAS_WIDTH } from "./canvas";
import { getNodeLayout } from "./node-layout";
import type { GraphNode } from "./demo-model";

const node = (kind: GraphNode["kind"] = "variable"): GraphNode => ({ id: "new", label: `New ${kind}`, kind, detail: "", x: 0, y: 0 });
const bounds = { left: 2400, right: 3040, top: 1600, bottom: 2080 };

describe("new element placement", () => {
  it.each(["variable", "stock", "cloud", "loop", "flow"] as const)("places a %s in the current panned and zoomed view", (kind) => {
    expect(placeNodeInViewport(node(kind), [], bounds)).toEqual({ x: 2720, y: 1840 });
  });

  it("finds a nearby free spot without leaving the visible area", () => {
    const existing = { ...node(), id: "existing", x: 2720, y: 1840 };
    const placed = placeNodeInViewport(node(), [existing], bounds);
    const size = getNodeLayout(node());
    expect(placed).not.toEqual({ x: existing.x, y: existing.y });
    expect(placed.x - size.width / 2).toBeGreaterThanOrEqual(bounds.left);
    expect(placed.x + size.width / 2).toBeLessThanOrEqual(bounds.right);
    expect(placed.y - size.height / 2).toBeGreaterThanOrEqual(bounds.top);
    expect(placed.y + size.height / 2).toBeLessThanOrEqual(bounds.bottom);
    expect(Math.abs(placed.x - existing.x) >= size.width || Math.abs(placed.y - existing.y) >= size.height).toBe(true);
  });

  it("keeps the whole element inside the model at the canvas edge", () => {
    const placed = placeNodeInViewport(node("cloud"), [], { left: CANVAS_WIDTH - 50, right: CANVAS_WIDTH + 200, top: CANVAS_HEIGHT - 50, bottom: CANVAS_HEIGHT + 200 });
    const size = getNodeLayout(node("cloud"));
    expect(placed.x + size.width / 2).toBeLessThanOrEqual(CANVAS_WIDTH);
    expect(placed.y + size.height / 2).toBeLessThanOrEqual(CANVAS_HEIGHT);
  });

  it("prefers visible overlap over placing an element offscreen when the view is crowded", () => {
    const tight = { left: 2600, right: 2840, top: 1780, bottom: 1900 };
    const first = placeNodeInViewport(node(), [], tight);
    expect(placeNodeInViewport(node(), [{ ...node(), ...first }], tight)).toEqual(first);
  });
});
