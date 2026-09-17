import { expect, it } from "vitest";
import { getPanBoundarySides, CANVAS_WIDTH, CANVAS_HEIGHT } from "./canvas";
const size = { width: 1000, height: 600 };
it("marks only the attempted sides, including corners", () => {
  expect(getPanBoundarySides({ x: 0, y: 0, zoom: 1 }, size, { x: 0, y: 20 })).toEqual(["top"]);
  expect(getPanBoundarySides({ x: 0, y: 0, zoom: 1 }, size, { x: 20, y: 20 })).toEqual(["top", "left"]);
  expect(getPanBoundarySides({ x: size.width - CANVAS_WIDTH, y: size.height - CANVAS_HEIGHT, zoom: 1 }, size, { x: -20, y: -20 })).toEqual(["right", "bottom"]);
});
it("does not mark inward movement or ordinary panning", () => {
  expect(getPanBoundarySides({ x: 0, y: 0, zoom: 1 }, size, { x: -20, y: -20 })).toEqual([]);
  expect(getPanBoundarySides({ x: -200, y: -200, zoom: .5 }, size, { x: 20, y: 20 })).toEqual([]);
});
