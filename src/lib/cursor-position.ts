export type FlowViewport = { x: number; y: number; zoom: number };

/** Convert a shared graph-space cursor point into this client's canvas pixels. */
export function cursorCanvasPosition(point: { x: number; y: number }, viewport: FlowViewport) {
  return {
    x: viewport.x + point.x * viewport.zoom,
    y: viewport.y + point.y * viewport.zoom,
  };
}

/** Keep a remote pointer visible when collaborators are looking at different canvas regions. */
export function visibleCursorPosition(position: { x: number; y: number }, width: number, height: number, margin = 12) {
  if (width <= 0 || height <= 0) return { x: position.x, y: position.y, isOffscreen: false };
  const maxX = Math.max(margin, width - margin - 24);
  const maxY = Math.max(margin, height - margin - 36);
  return {
    x: Math.max(margin, Math.min(maxX, position.x)),
    y: Math.max(margin, Math.min(maxY, position.y)),
    isOffscreen: position.x < margin || position.x > width - margin || position.y < margin || position.y > height - margin,
  };
}
