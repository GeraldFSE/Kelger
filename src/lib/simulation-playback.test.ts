import { expect, it } from "vitest";
import { playbackIndexAtTime } from "./simulation-playback";

it("seeks to the nearest sample and clamps out-of-range times", () => {
  const points = [{ time: 10 }, { time: 10.25 }, { time: 10.5 }, { time: 11 }];
  expect(playbackIndexAtTime(points, 10.5)).toBe(2);
  expect(playbackIndexAtTime(points, 10.3)).toBe(1);
  expect(playbackIndexAtTime(points, -1)).toBe(0);
  expect(playbackIndexAtTime(points, 100)).toBe(3);
  expect(playbackIndexAtTime([], 10)).toBe(0);
  expect(playbackIndexAtTime(points, NaN)).toBe(0);
});
