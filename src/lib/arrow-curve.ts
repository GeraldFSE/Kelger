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

/**
 * Where a causal arrow's polarity sign goes, as Vensim draws it: beside the
 * arrowhead, `back` canvas px behind the rendered tip along the curve and
 * `side` px off it — on the outside of the bend for a curved arrow, and on the
 * left of the direction of travel for a straight one (above a left-to-right
 * arrow).
 */
export function polarityAnchor(source: Point, control: Point, target: Point, options: { gap?: number; back?: number; side?: number } = {}) {
  const { gap = 12, back = 10, side = 13 } = options;
  const { end } = arrowWithClearance(source, control, target, gap);
  // Direction of travel at the tip: the tangent of the quadratic at its end, i.e. from the control point to the target.
  let tx = target.x - control.x, ty = target.y - control.y;
  if (Math.hypot(tx, ty) < 1e-9) { tx = target.x - source.x; ty = target.y - source.y; }
  const length = Math.hypot(tx, ty) || 1;
  const dx = tx / length, dy = ty / length;
  // Left of travel in screen coordinates (y down): east-bound arrows get their sign above.
  let nx = dy, ny = -dx;
  // A curved arrow bulges toward its control point; put the sign on that, outer, side.
  const midX = (source.x + target.x) / 2, midY = (source.y + target.y) / 2;
  const bulgeX = control.x - midX, bulgeY = control.y - midY;
  if (Math.hypot(bulgeX, bulgeY) > 1 && nx * bulgeX + ny * bulgeY < 0) { nx = -nx; ny = -ny; }
  return { x: end.x - dx * back + nx * side, y: end.y - dy * back + ny * side };
}
