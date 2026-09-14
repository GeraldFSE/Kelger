import { expect, it } from "vitest";
import { anchoredPopoverPosition } from "./popover-position";
it("stays beside the opening point and flips using the measured size", () => {
  const size = { width: 288, height: 550 }, viewport = { width: 1000, height: 800 };
  expect(anchoredPopoverPosition({ x: 100, y: 100 }, size, viewport)).toEqual({ left: 114, top: 114 });
  expect(anchoredPopoverPosition({ x: 950, y: 740 }, size, viewport)).toEqual({ left: 648, top: 176 });
  expect(anchoredPopoverPosition({ x: 20, y: 400 }, size, viewport).top).toBe(12);
});
