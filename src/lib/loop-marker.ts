/**
 * Vensim's loop marker: a circular arrow of about 300° with its label inside.
 * A clockwise loop (Vensim shape 4, as Thu Flu's R) ends top-left with the head
 * pointing up; a counter-clockwise loop (shape 5, as B1 and B2) is its mirror
 * image, ending top-right.
 */

export type LoopDirection = "clockwise" | "counterclockwise";

export const LOOP_DIRECTIONS: LoopDirection[] = ["clockwise", "counterclockwise"];

export const isLoopDirection = (value: unknown): value is LoopDirection => value === "clockwise" || value === "counterclockwise";

/**
 * As Vensim draws it, a clockwise arc starts at 12 o'clock and runs round to
 * about 10 o'clock, so the head sits top-left pointing steeply up (screen
 * angles, y down: −90° to 210°). Counter-clockwise is the mirror image, head
 * at about 2 o'clock.
 */
const START = (-90 * Math.PI) / 180;
const END = (210 * Math.PI) / 180;

/** SVG geometry for a marker of the given diameter; counter-clockwise markers are the clockwise ones mirrored left to right. */
export function loopArrowGeometry(size: number, direction: LoopDirection = "clockwise") {
  const centre = size / 2;
  const radius = Math.max(4, size / 2 - 5);
  const mirror = (x: number) => (direction === "clockwise" ? x : size - x);
  const point = (angle: number, r = radius) => ({ x: mirror(centre + r * Math.cos(angle)), y: centre + r * Math.sin(angle) });
  const start = point(START);
  const end = point(END);
  // Travel direction at the end of a clockwise (increasing-angle) arc is (−sin, cos); mirroring flips its x.
  const travel = { x: (direction === "clockwise" ? 1 : -1) * -Math.sin(END), y: Math.cos(END) };
  const head = Math.max(5, size * 0.13);
  const tip = { x: end.x + travel.x * head, y: end.y + travel.y * head };
  const wing = { x: -travel.y * head * 0.6, y: travel.x * head * 0.6 };
  const round = (value: number) => Math.round(value * 100) / 100;
  const at = (p: { x: number; y: number }) => `${round(p.x)} ${round(p.y)}`;
  return {
    arc: `M ${at(start)} A ${round(radius)} ${round(radius)} 0 1 ${direction === "clockwise" ? 1 : 0} ${at(end)}`,
    head: `M ${at(tip)} L ${at({ x: end.x + wing.x, y: end.y + wing.y })} L ${at({ x: end.x - wing.x, y: end.y - wing.y })} Z`,
    tip,
    end,
  };
}

/** Smallest and largest loop marker diameters, in canvas px. */
export const LOOP_SIZE_MIN = 40;
export const LOOP_SIZE_MAX = 200;

export const clampLoopSize = (size: number) => Math.round(Math.max(LOOP_SIZE_MIN, Math.min(LOOP_SIZE_MAX, size)));

/**
 * The marker's diameter: the size the learner dragged it to (Vensim stores one
 * per loop, 62–68 px in Thu Flu), otherwise a circle just large enough for its
 * label.
 */
export function loopMarkerSize(label: string, size?: number) {
  if (typeof size === "number" && Number.isFinite(size)) return clampLoopSize(size);
  const longest = Math.max(1, ...label.split(/\r?\n/).map((line) => line.trim().length));
  return Math.min(140, Math.max(64, Math.round(longest * 9 + 34)));
}

/** Diameter after dragging the resize dot to `point`: twice its distance from the centre. */
export function loopSizeFromDrag(centre: { x: number; y: number }, point: { x: number; y: number }) {
  return clampLoopSize(2 * Math.hypot(point.x - centre.x, point.y - centre.y));
}
