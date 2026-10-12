// Keep the working surface generous enough to feel open at Canopy's zoom range.
// The boundary is still finite so the editor can give a useful edge warning.
export const GRID_SIZE = 16;
export const CANVAS_WIDTH = 5200;
export const CANVAS_HEIGHT = 3400;
// Node bounds are measured from the actual edge of the working surface. Keep
// the layout helpers on the grid, but do not add a hidden inset to node motion.
export const CANVAS_PADDING = 0;

type NodeSize = { width: number; height: number };
export type CanvasBoundarySide = "top" | "right" | "bottom" | "left";

/** Report only boundaries the requested screen-space pan pushes against. */
export function getPanBoundarySides(viewport: { x: number; y: number; zoom: number }, size: { width: number; height: number }, delta: { x: number; y: number }): CanvasBoundarySide[] {
  const sides: CanvasBoundarySide[] = [];
  if (delta.y > 0 && viewport.y + delta.y >= 0) sides.push("top");
  if (delta.x < 0 && viewport.x + delta.x <= size.width - CANVAS_WIDTH * viewport.zoom) sides.push("right");
  if (delta.y < 0 && viewport.y + delta.y <= size.height - CANVAS_HEIGHT * viewport.zoom) sides.push("bottom");
  if (delta.x > 0 && viewport.x + delta.x >= 0) sides.push("left");
  return sides;
}

function getNodeBounds(size?: NodeSize) {
  const halfWidth = (size?.width ?? 0) / 2;
  const halfHeight = (size?.height ?? 0) / 2;
  return {
    minX: CANVAS_PADDING + halfWidth,
    maxX: CANVAS_WIDTH - CANVAS_PADDING - halfWidth,
    minY: CANVAS_PADDING + halfHeight,
    maxY: CANVAS_HEIGHT - CANVAS_PADDING - halfHeight,
  };
}

export function snapCanvasPoint(point: { x: number; y: number }, size?: NodeSize) {
  const bounds = getNodeBounds(size);
  return {
    x: Math.min(bounds.maxX, Math.max(bounds.minX, Math.round(point.x / GRID_SIZE) * GRID_SIZE)),
    y: Math.min(bounds.maxY, Math.max(bounds.minY, Math.round(point.y / GRID_SIZE) * GRID_SIZE)),
  };
}

export function clampCanvasPoint(point: { x: number; y: number }, size?: NodeSize) {
  const bounds = getNodeBounds(size);
  return {
    x: Math.min(bounds.maxX, Math.max(bounds.minX, Math.round(point.x))),
    y: Math.min(bounds.maxY, Math.max(bounds.minY, Math.round(point.y))),
  };
}

export function getCanvasBoundarySides(point: { x: number; y: number }, size?: NodeSize): CanvasBoundarySide[] {
  const threshold = CANVAS_PADDING + GRID_SIZE / 2;
  const halfWidth = (size?.width ?? 0) / 2;
  const halfHeight = (size?.height ?? 0) / 2;
  const sides: CanvasBoundarySide[] = [];
  if (point.y - halfHeight <= threshold) sides.push("top");
  if (point.x + halfWidth >= CANVAS_WIDTH - threshold) sides.push("right");
  if (point.y + halfHeight >= CANVAS_HEIGHT - threshold) sides.push("bottom");
  if (point.x - halfWidth <= threshold) sides.push("left");
  return sides;
}

export const CANVAS_CENTER = { x: CANVAS_WIDTH / 2, y: CANVAS_HEIGHT / 2 };

/** Middle of the box around the nodes' centres; the canvas centre for an empty model. */
export function getModelCenter(nodes: ReadonlyArray<{ x: number; y: number }>) {
  if (!nodes.length) return { ...CANVAS_CENTER };
  const xs = nodes.map((node) => node.x);
  const ys = nodes.map((node) => node.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/**
 * Moves a whole model by one grid-aligned offset so it sits in the middle of the
 * canvas. Relative layout (and so loop sizes and arrow curves) is unchanged.
 */
export function centerModelOnCanvas<T extends { x: number; y: number }>(nodes: T[]): T[] {
  const center = getModelCenter(nodes);
  const dx = Math.round((CANVAS_CENTER.x - center.x) / GRID_SIZE) * GRID_SIZE;
  const dy = Math.round((CANVAS_CENTER.y - center.y) / GRID_SIZE) * GRID_SIZE;
  if (!dx && !dy) return nodes;
  return nodes.map((node) => ({ ...node, x: node.x + dx, y: node.y + dy }));
}
