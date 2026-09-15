/** Snap a requested time to a recorded sample, including nonzero starts and uneven intervals. */
export function playbackIndexAtTime(points: Array<{ time: number }>, time: number) {
  if (!points.length || !Number.isFinite(time)) return 0;
  return points.reduce((nearest, point, index) => Math.abs(point.time - time) < Math.abs(points[nearest].time - time) ? index : nearest, 0);
}
