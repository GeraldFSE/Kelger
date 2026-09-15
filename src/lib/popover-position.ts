export function anchoredPopoverPosition(anchor: { x: number; y: number }, size: { width: number; height: number }, viewport: { width: number; height: number }) {
  const margin = 12, gap = 14;
  const x = anchor.x + gap + size.width <= viewport.width - margin ? anchor.x + gap : anchor.x - gap - size.width;
  const y = anchor.y + gap + size.height <= viewport.height - margin ? anchor.y + gap : anchor.y - gap - size.height;
  return {
    left: Math.max(margin, Math.min(x, viewport.width - size.width - margin)),
    top: Math.max(margin, Math.min(y, viewport.height - size.height - margin)),
  };
}
