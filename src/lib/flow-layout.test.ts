import { describe, expect, it } from "vitest";
import { getFlowLayout, getValveAdornment } from "./flow-layout";
import { CLOUD_SIZE, getNodeLayout } from "./node-layout";
import type { GraphNode } from "./demo-model";

const node = (x: number, y: number, kind: GraphNode["kind"] = "stock"): GraphNode => ({ id: `${x}-${y}`, label: "Node", kind, x, y, detail: "" });

describe("flow alignment", () => {
  it("places labels off the pipe and keeps arrow targets on the valve", () => {
    const horizontal = getValveAdornment(true);
    expect(horizontal).toMatchObject({ width: 22, height: 30 });
    expect(horizontal.labelTop).toBeGreaterThan(horizontal.height);
    const vertical = getValveAdornment(false);
    expect(vertical).toMatchObject({ width: 30, height: 22 });
    expect(vertical.labelLeft).toBeGreaterThan(vertical.width);
    expect(vertical.labelTop).toBe(vertical.height / 2);
  });
  it("uses visible endpoint bounds, not the midpoint between unequal nodes", () => {
    const layout = getFlowLayout(node(0, 0, "cloud"), node(400, 0));
    expect(layout.sourceX).toBe(CLOUD_SIZE.width / 2);
    expect(layout.targetX).toBe(400 - getNodeLayout(node(400, 0)).width / 2);
    expect(layout.x).toBe((layout.sourceX + layout.targetX) / 2);
    expect(layout.y).toBe(0);
    expect(layout.valveHorizontal).toBe(true);
  });
  it.each([[400, 0, true], [-400, 0, true], [0, 400, false], [0, -400, false]] as const)("centres a straight valve towards %s,%s", (x, y, horizontal) => {
    const layout = getFlowLayout(node(0, 0), node(x, y));
    expect(layout.x).toBe(x / 2);
    expect(layout.y).toBe(y / 2);
    expect(layout.valveHorizontal).toBe(horizontal);
  });
  it("orients a valve along the middle segment of a stepped pipe", () => {
    expect(getFlowLayout(node(0, 0), node(400, 100)).valveHorizontal).toBe(false);
    expect(getFlowLayout(node(0, 0), node(100, 400)).valveHorizontal).toBe(true);
  });
  it("keeps cloud geometry independent of its hidden name", () => {
    expect(getNodeLayout({ ...node(0, 0, "cloud"), label: "A long source name" })).toEqual({ width: 112, height: 56 });
  });
});
