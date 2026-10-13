import { describe, expect, it } from "vitest";
import { cursorCanvasPosition, visibleCursorPosition } from "./cursor-position";

describe("cursorCanvasPosition", () => {
  it("maps shared graph coordinates through each viewer's pan and zoom", () => {
    expect(cursorCanvasPosition({ x: 2400, y: 1600 }, { x: -1800, y: -1200, zoom: 0.75 }))
      .toEqual({ x: 0, y: 0 });
  });
});

describe("visibleCursorPosition", () => {
  it("keeps an off-screen collaborator cursor visible at the nearest canvas edge", () => {
    expect(visibleCursorPosition({ x: -4, y: 220 }, 800, 600)).toEqual({ x: 12, y: 220, isOffscreen: true });
    expect(visibleCursorPosition({ x: 400, y: 900 }, 800, 600)).toEqual({ x: 400, y: 552, isOffscreen: true });
  });

  it("preserves the exact position for a cursor inside the canvas", () => {
    expect(visibleCursorPosition({ x: 360, y: 240 }, 800, 600)).toEqual({ x: 360, y: 240, isOffscreen: false });
  });
});
