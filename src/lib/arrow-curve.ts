import { MAX_ARROW_CURVE } from "./demo-model";

type Point = { x: number; y: number };

/** Shorten the rendered curve, leaving the saved geometry and drag handle unchanged. */
export function arrowWithClearance(source: Point, control: Point, target: Point, gap = 12) {
  const clearance = Math.min(Math.max(0, gap), Math.hypot(target.x - source.x, target.y - source.y) / 3);
  const pointAt = (t: number) => ({
    x: (1 - t) ** 2 * source.x + 2 * (1 - t) * t * control.x + t * t * target.x,
    y: (1 - t) ** 2 * source.y + 2 * (1 - t) * t * control.y + t * t * target.y,
  });
  let low = 0;
  let high = 1;
  for (let i = 0; i < 24; i++) {
    const t = (low + high) / 2;
    const point = pointAt(t);
    if (Math.hypot(point.x - target.x, point.y - target.y) > clearance) low = t;
    else high = t;
  }
  const t = (low + high) / 2;
  const end = pointAt(t);
  // De Casteljau subdivision preserves the original curve up to its new tip.
  const shortenedControl = { x: source.x + t * (control.x - source.x), y: source.y + t * (control.y - source.y) };
  return { end, path: `M ${source.x} ${source.y} Q ${shortenedControl.x} ${shortenedControl.y} ${end.x} ${end.y}` };
}

/** Pointer coordinates are canvas coordinates, so dragging works at any zoom. */
export function curveAfterDrag(original: number, start: { x: number; y: number }, point: { x: number; y: number }, normal: { x: number; y: number }) {
  const offset = original + 2 * ((point.x - start.x) * normal.x + (point.y - start.y) * normal.y);
  return Math.max(-MAX_ARROW_CURVE, Math.min(MAX_ARROW_CURVE, Math.round(offset)));
}
