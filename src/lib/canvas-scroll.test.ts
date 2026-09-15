import { expect, it } from "vitest";
import { horizontalScrollDelta } from "./canvas-scroll";

const wheel = { shiftKey: true, metaKey: false, ctrlKey: false, deltaX: 0, deltaY: 120 };
it("normalizes raw and browser-remapped Shift scrolling without doubling movement", () => {
  expect(horizontalScrollDelta(wheel)).toBe(120);
  expect(horizontalScrollDelta({ ...wheel, deltaY: -120 })).toBe(-120);
  expect(horizontalScrollDelta({ ...wheel, deltaX: 120, deltaY: 0 })).toBe(120);
  expect(horizontalScrollDelta({ ...wheel, deltaX: 120 })).toBe(120);
});
it("leaves ordinary scrolling and modifier zoom to React Flow", () => {
  expect(horizontalScrollDelta({ ...wheel, shiftKey: false })).toBeNull();
  expect(horizontalScrollDelta({ ...wheel, metaKey: true })).toBeNull();
  expect(horizontalScrollDelta({ ...wheel, ctrlKey: true })).toBeNull();
});
