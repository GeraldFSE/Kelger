import { describe, expect, it } from "vitest";
import { fitObservedTrend, regressionCurve, regressionTimeWeights, rootMeanSquaredGap, trendValue } from "./estimation-regression";

describe("observed least-squares regression", () => {
  it("matches the NIST Norris certified coefficients and residual sum of squares", () => {
    // NIST StRD Norris: https://www.itl.nist.gov/div898/strd/lls/data/LINKS/DATA/Norris.dat
    const data = [
      [0.1, 0.2], [338.8, 337.4], [118.1, 118.2], [888, 884.6], [9.2, 10.1], [228.1, 226.5],
      [668.5, 666.3], [998.5, 996.3], [449.1, 448.6], [778.9, 777], [559.2, 558.2], [0.3, 0.4],
      [0.1, 0.6], [778.1, 775.5], [668.8, 666.9], [339.3, 338], [448.9, 447.5], [10.8, 11.6],
      [557.7, 556], [228.3, 228.1], [998, 995.8], [888.8, 887.6], [119.6, 120.2], [0.3, 0.3],
      [0.6, 0.3], [557.6, 556.8], [339.3, 339.1], [888, 887.2], [998.5, 999], [778.9, 779],
      [10.2, 11.1], [117.6, 118.3], [228.9, 229.2], [668.4, 669.1], [449.2, 448.9], [0.2, 0.5],
    ];
    const trend = fitObservedTrend(data.map(([value, time]) => ({ time, value })));
    expect(trend.slope).toBeCloseTo(1.00211681802045, 13);
    expect(trend.intercept).toBeCloseTo(-0.262323073774029, 11);
    expect(trend.observationRmse ** 2 * data.length).toBeCloseTo(26.6173985294224, 10);
    // Integer shifts retain the same slope, despite very large predictor/response offsets.
    const shifted = fitObservedTrend(data.map(([value, time]) => ({ time: 1e12 + Math.round(time * 10), value: 1e12 + Math.round(value * 10) })));
    expect(shifted.slope).toBeCloseTo(trend.slope, 13);
  });
  it("finds a known least-squares line from noisy, unsorted irregular observations", () => {
    const points = [{ time: 3, value: 9 }, { time: 1, value: 1 }, { time: 2, value: 4 }];
    const before = JSON.stringify(points), trend = fitObservedTrend(points);
    expect(trend.slope).toBeCloseTo(4, 12);
    expect(trend.intercept).toBeCloseTo(-10 / 3, 12);
    expect(trend.observationRmse).toBeCloseTo(Math.sqrt(2 / 9), 12);
    expect(trendValue(trend, 1.125)).toBeCloseTo(7 / 6, 12);
    expect(JSON.stringify(points)).toBe(before);
  });

  it("supports constant and all-zero observations without inventing a slope", () => {
    for (const value of [0, -5, 20, 1e308]) {
      const trend = fitObservedTrend([{ time: 0.17, value }, { time: 2.91, value }, { time: 4, value }]);
      expect(trend.slope).toBe(0);
      expect(trend.intercept).toBe(value);
      expect(trend.observationRmse).toBe(0);
      expect(trendValue(trend, 1)).toBe(value);
    }
  });

  it("evaluates accurately with large time offsets and retains exact observation endpoints", () => {
    const trend = fitObservedTrend([{ time: 1e12 + 0.125, value: 4.5 }, { time: 1e12 + 2.125, value: 12.5 }]);
    expect(trendValue(trend, 1e12 + 1.125)).toBeCloseTo(8.5, 12);
    const curve = regressionCurve(trend, [1e12, 1e12 + 1, 1e12 + 2, 1e12 + 3]);
    expect(curve.times).toEqual([1e12 + 0.125, 1e12 + 1, 1e12 + 2, 1e12 + 2.125]);
    expect(curve.values).toEqual([4.5, 8, 12, 12.5]);
  });

  it("supports a shorter observation range than one model step and weights partial steps by duration", () => {
    const trend = fitObservedTrend([{ time: 0.1, value: 1 }, { time: 0.2, value: 2 }]);
    expect(regressionCurve(trend, [0, 1]).times).toEqual([0.1, 0.2]);
    const weights = regressionTimeWeights([0.1, 0.25, 0.5]);
    expect(weights).toEqual([0.18749999999999997, 0.5, 0.3125]);
    expect(weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 12);
    expect(rootMeanSquaredGap([1, 2, 3], [0, 0, 0], weights)).toBeCloseTo(Math.sqrt(5), 12);
    expect(rootMeanSquaredGap([1e200, 1e200], [0, 0])).toBe(1e200);
  });

  it("rejects insufficient, identical or non-finite times and values", () => {
    for (const points of [[], [{ time: 1, value: 2 }], [{ time: 1, value: 2 }, { time: 1, value: 4 }]]) expect(() => fitObservedTrend(points)).toThrow(/distinct times/);
    expect(() => fitObservedTrend([{ time: NaN, value: 1 }, { time: 2, value: 3 }])).toThrow(/finite/);
    expect(() => fitObservedTrend([{ time: 0, value: Infinity }, { time: 2, value: 3 }])).toThrow(/finite/);
  });
  it("anchors the line at a representable time when the exact mean time cannot be represented", () => {
    const time = 1e16;
    const trend = fitObservedTrend([{ time, value: 0 }, { time: time + 2, value: 2 }]);
    expect(trend.slope).toBe(1);
    expect(trendValue(trend, time)).toBe(0);
    expect(trendValue(trend, time + 2)).toBe(2);
    expect(trend.observationRmse).toBe(0);
  });
  it("retains small response changes on a large constant offset and subnormal observations", () => {
    const trend = fitObservedTrend([0, 1, 2].map(time => ({ time, value: 1e12 + time })));
    expect(trend.slope).toBeCloseTo(1, 12);
    expect(trend.observationRmse).toBe(0);
    const tiny = fitObservedTrend([{ time: 0, value: Number.MIN_VALUE }, { time: 1, value: 2 * Number.MIN_VALUE }]);
    expect(tiny.slope).toBe(Number.MIN_VALUE);
    expect(trendValue(tiny, 0)).toBe(Number.MIN_VALUE);
    expect(trendValue(tiny, 1)).toBe(2 * Number.MIN_VALUE);
  });
  it("computes finite predictions and RMSE when intermediate differences overflow", () => {
    const trend = fitObservedTrend([{ time: 0, value: -1e308 }, { time: 2, value: 1e308 }]);
    expect(trendValue(trend, 0)).toBe(-1e308);
    expect(trendValue(trend, 2)).toBe(1e308);
    const predictions = [1e308, ...Array(99).fill(0)], targets = [-1e308, ...Array(99).fill(0)];
    expect(rootMeanSquaredGap(predictions, targets) / 2e307).toBeCloseTo(1, 12);
    expect(regressionTimeWeights([0, 1e308])).toEqual([0.5, 0.5]);
  });
  it("rejects invalid grids, mismatched samples and invalid weights instead of returning a false zero", () => {
    for (const times of [[], [1], [1, 1], [2, 1], [0, NaN]]) expect(() => regressionTimeWeights(times)).toThrow(/times/);
    expect(() => rootMeanSquaredGap([], [])).toThrow(/samples/);
    expect(() => rootMeanSquaredGap([1], [1, 2])).toThrow(/samples/);
    for (const weights of [[-1, 2], [0, 0], [1], [NaN, 1]]) expect(() => rootMeanSquaredGap([1, 2], [0, 0], weights)).toThrow(/weights/);
    const trend = fitObservedTrend([{ time: 0, value: 0 }, { time: 2, value: 2 }]);
    expect(() => regressionCurve(trend, [2, 1])).toThrow(/times/);
    expect(() => regressionCurve(trend, [0, 0, 1])).toThrow(/times/);
  });
  it("normalises weighted RMSE and supports the full model sample limit without argument spreading", () => {
    expect(rootMeanSquaredGap([1, 2], [0, 0], [1e308, 1e308])).toBeCloseTo(Math.sqrt(2.5), 12);
    expect(rootMeanSquaredGap([9, 2], [0, 0], [0, 1])).toBe(2);
    expect(rootMeanSquaredGap(Array(50001).fill(1e308), Array(50001).fill(-1e307))).toBe(1.1e308);
  });
});
