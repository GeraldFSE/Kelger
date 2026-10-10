import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { getNodeLayout } from "@/lib/node-layout";
import { createSessionFile, parseSessionFile } from "@/lib/session-file";
import { LOOP_SIZE_MAX, LOOP_SIZE_MIN, clampLoopSize, isLoopDirection, loopArrowGeometry, loopMarkerSize, loopSizeFromDrag } from "@/lib/loop-marker";

describe("loop marker geometry (Vensim's circular arrow)", () => {
  it("ends a clockwise loop top-left with the head pointing up and to the right, like Thu Flu's R", () => {
    const { end, tip, arc } = loopArrowGeometry(64, "clockwise");
    expect(end.x).toBeLessThan(32);
    expect(end.y).toBeLessThan(32);
    expect(tip.y).toBeLessThan(end.y);
    expect(tip.x).toBeGreaterThan(end.x);
    expect(arc).toMatch(/ 0 1 1 /);
  });

  it("mirrors a counter-clockwise loop: ends top-right with the head pointing up and to the left, like B1", () => {
    const clockwise = loopArrowGeometry(64, "clockwise");
    const counter = loopArrowGeometry(64, "counterclockwise");
    expect(counter.end.x).toBeGreaterThan(32);
    expect(counter.tip.y).toBeLessThan(counter.end.y);
    expect(counter.tip.x).toBeLessThan(counter.end.x);
    expect(counter.end.x).toBeCloseTo(64 - clockwise.end.x, 6);
    expect(counter.end.y).toBeCloseTo(clockwise.end.y, 6);
    expect(counter.arc).toMatch(/ 0 1 0 /);
  });

  it("leaves the gap at the top and keeps the arrow inside its box", () => {
    for (const direction of ["clockwise", "counterclockwise"] as const) {
      const { end, tip } = loopArrowGeometry(64, direction);
      for (const point of [end, tip]) {
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThanOrEqual(64);
        expect(point.y).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("sizes the circle to its label and lays a loop node out as a circle", () => {
    expect(loopMarkerSize("B1")).toBe(64);
    expect(loopMarkerSize("Reinforcing")).toBeGreaterThan(64);
    expect(loopMarkerSize("x".repeat(80))).toBe(140);
    const layout = getNodeLayout({ id: "l", label: "B1", kind: "loop", x: 0, y: 0, detail: "" });
    expect(layout.width).toBe(layout.height);
  });

  it("accepts only the two directions", () => {
    expect(isLoopDirection("clockwise")).toBe(true);
    expect(isLoopDirection("counterclockwise")).toBe(true);
    expect(isLoopDirection("anticlockwise")).toBe(false);
  });
});

describe("loop direction in model files", () => {
  const loop = (extra: Record<string, unknown> = {}) => ({ format: "utc2704-session", version: 1, nodes: [{ id: "r", label: "R", kind: "loop", x: 0, y: 0, detail: "", ...extra }], edges: [] });

  it("keeps the direction through export and import, and old files without one stay clockwise by default", () => {
    const counter = parseSessionFile(JSON.parse(JSON.stringify(createSessionFile("p", "P", [{ id: "b1", label: "B1", kind: "loop", x: 0, y: 0, detail: "", loopDirection: "counterclockwise" }], []))));
    expect(counter.ok && counter.value.nodes[0].loopDirection).toBe("counterclockwise");
    const legacy = parseSessionFile(loop());
    expect(legacy.ok && legacy.value.nodes[0].loopDirection).toBeUndefined();
  });

  it("refuses a direction it does not know", () => {
    expect(parseSessionFile(loop({ loopDirection: "sideways" }))).toEqual({ ok: false, error: "Import failed: loop \"r\" must turn clockwise or counterclockwise." });
  });

  it("matches Vensim's Thu Flu: R turns clockwise, B1 and B2 counter-clockwise", () => {
    const thuFlu = parseSessionFile(JSON.parse(readFileSync(fileURLToPath(new URL("../../thu-flu-sfd.json", import.meta.url)), "utf8")));
    if (!thuFlu.ok) throw new Error(thuFlu.error);
    expect(thuFlu.value.nodes.filter((node) => node.kind === "loop").map((node) => `${node.label}:${node.loopDirection}`)).toEqual(["R:clockwise", "B1:counterclockwise", "B2:counterclockwise"]);
  });
});

describe("loop marker size", () => {
  it("uses the dragged size, kept between 40 and 200 px, and falls back to fitting the label", () => {
    expect(loopMarkerSize("B1", 90)).toBe(90);
    expect(loopMarkerSize("B1", 10)).toBe(LOOP_SIZE_MIN);
    expect(loopMarkerSize("B1", 900)).toBe(LOOP_SIZE_MAX);
    expect(loopMarkerSize("B1")).toBe(64);
    expect(getNodeLayout({ id: "l", label: "R", kind: "loop", x: 0, y: 0, detail: "", loopSize: 62 })).toEqual({ width: 62, height: 62 });
  });

  it("turns a drag of the resize dot into a diameter: twice the distance from the centre", () => {
    expect(loopSizeFromDrag({ x: 100, y: 100 }, { x: 130, y: 140 })).toBe(100);
    expect(loopSizeFromDrag({ x: 0, y: 0 }, { x: 1, y: 1 })).toBe(LOOP_SIZE_MIN);
    expect(clampLoopSize(64.4)).toBe(64);
  });

  it("keeps the size through a model file, clamps odd values, and gives Thu Flu Vensim's sizes", () => {
    const file = (loopSize: unknown) => ({ format: "utc2704-session", version: 1, nodes: [{ id: "r", label: "R", kind: "loop", x: 0, y: 0, detail: "", loopSize }], edges: [] });
    const kept = parseSessionFile(file(90));
    expect(kept.ok && kept.value.nodes[0].loopSize).toBe(90);
    const clamped = parseSessionFile(file(5000));
    expect(clamped.ok && clamped.value.nodes[0].loopSize).toBe(LOOP_SIZE_MAX);
    expect(parseSessionFile(file("big"))).toEqual({ ok: false, error: "Import failed: loop \"r\" has an invalid size." });
    const thuFlu = parseSessionFile(JSON.parse(readFileSync(fileURLToPath(new URL("../../thu-flu-sfd.json", import.meta.url)), "utf8")));
    if (!thuFlu.ok) throw new Error(thuFlu.error);
    expect(thuFlu.value.nodes.filter((node) => node.kind === "loop").map((node) => `${node.label}:${node.loopSize}`)).toEqual(["R:62", "B1:64", "B2:68"]);
  });
});
