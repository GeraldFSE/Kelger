/** Browsers differ on whether Shift-wheel arrives as deltaX or deltaY. */
export function horizontalScrollDelta(event: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean; deltaX: number; deltaY: number }): number | null {
  if (!event.shiftKey || event.metaKey || event.ctrlKey) return null;
  return event.deltaX || event.deltaY;
}
