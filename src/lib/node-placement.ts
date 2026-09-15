import { CANVAS_HEIGHT, CANVAS_WIDTH, GRID_SIZE, snapCanvasPoint } from "@/lib/canvas";
import type { GraphNode } from "@/lib/demo-model";
import { getNodeLayout } from "@/lib/node-layout";

export type VisibleCanvasBounds = { left: number; top: number; right: number; bottom: number };

/** Prefer the visible center, then nearby free positions without leaving the viewport. */
export function placeNodeInViewport(node: GraphNode, nodes: GraphNode[], bounds: VisibleCanvasBounds) {
  const size = getNodeLayout(node);
  const left = Math.max(0, bounds.left), right = Math.min(CANVAS_WIDTH, bounds.right);
  const top = Math.max(0, bounds.top), bottom = Math.min(CANVAS_HEIGHT, bounds.bottom);
  const center = snapCanvasPoint({ x: (left + right) / 2, y: (top + bottom) / 2 }, size);
  const fits = (point: { x: number; y: number }) => point.x - size.width / 2 >= left
    && point.x + size.width / 2 <= right && point.y - size.height / 2 >= top && point.y + size.height / 2 <= bottom;
  const occupied = nodes.map((other) => ({ ...getNodeLayout(other), x: other.x, y: other.y }));
  const free = (point: { x: number; y: number }) => occupied.every((other) =>
    Math.abs(point.x - other.x) >= (size.width + other.width) / 2 + GRID_SIZE
    || Math.abs(point.y - other.y) >= (size.height + other.height) / 2 + GRID_SIZE);
  const candidates = Array.from({ length: 81 }, (_, index) => ({
    x: center.x + (index % 9 - 4) * (Math.ceil(size.width / GRID_SIZE) + 1) * GRID_SIZE,
    y: center.y + (Math.floor(index / 9) - 4) * (Math.ceil(size.height / GRID_SIZE) + 1) * GRID_SIZE,
  })).sort((a, b) => Math.hypot(a.x - center.x, a.y - center.y) - Math.hypot(b.x - center.x, b.y - center.y));
  return candidates.find((candidate) => fits(candidate) && free(candidate)) ?? center;
}
