export const REGRESSION_FIT_TARGET = "linear-trend-v1" as const;
export type EstimationFitTarget = "observations" | typeof REGRESSION_FIT_TARGET;
export type ObservedTrend = {
  method: "ordinary-least-squares";
  slope: number; intercept: number;
  /** Centred representation avoids cancellation when evaluating large time offsets. */
  origin: number; valueAtOrigin: number;
  start: number; end: number; observationRmse: number;
};
export type RegressionCurve = ObservedTrend & { times: number[]; values: number[] };

/** Neumaier summation keeps small centred contributions when many observations cancel. */
function sum(values: number[]) {
  let total = 0, correction = 0;
  for (const value of values) {
    const next = total + value;
    correction += Math.abs(total) >= Math.abs(value) ? (total - next) + value : (value - next) + total;
    total = next;
  }
  return total + correction;
}
const maximumMagnitude = (values: number[]) => values.reduce((maximum, value) => Math.max(maximum, Math.abs(value)), 0);

function addScaled(base: number, coefficient: number, scale: number) {
  const direct = base + coefficient * scale;
  // The product can overflow even when cancellation with base leaves a finite answer.
  const value = Number.isFinite(direct) ? direct : (base / scale + coefficient) * scale;
  if (!Number.isFinite(value)) throw new Error("The observed regression line exceeds the supported numeric range.");
  return value;
}

export function trendValue(trend: ObservedTrend, time: number) {
  return addScaled(trend.valueAtOrigin, trend.slope, time - trend.origin);
}

/** Equal-weight OLS of the original measurements, independent of simulation sampling. */
export function fitObservedTrend(points: Array<{ time: number; value: number }>): ObservedTrend {
  if (points.some(point => !Number.isFinite(point.time) || !Number.isFinite(point.value))) throw new Error("Regression needs finite times and observed values.");
  const start = Math.min(...points.map(point => point.time)), end = Math.max(...points.map(point => point.time)), duration = end - start;
  if (points.length < 2 || !(duration > 0) || !Number.isFinite(duration)) throw new Error("Enter observations at two or more distinct times to fit a regression line.");
  // Subtract a real observation before scaling so a large response offset does not erase its variation.
  const anchor = points[0].value, differences = points.map(point => point.value - anchor);
  const finiteDifferences = differences.every(Number.isFinite);
  const magnitude = maximumMagnitude(finiteDifferences ? differences : points.map(point => point.value)) || 1;
  const xs = points.map(point => (point.time - start) / duration);
  const ys = points.map((point, index) => finiteDifferences ? differences[index] / magnitude : point.value / magnitude - anchor / magnitude);
  const meanX = sum(xs) / points.length, meanY = sum(ys) / points.length;
  const covariance = sum(xs.map((x, index) => (x - meanX) * (ys[index] - meanY)));
  const variance = sum(xs.map(x => (x - meanX) ** 2));
  const scaledSlope = covariance / variance, timeScale = magnitude / duration;
  let slope = scaledSlope * timeScale;
  if (!Number.isFinite(slope) || (slope === 0 && scaledSlope !== 0)) slope = (scaledSlope * magnitude) / duration;
  // The mean time may fall between representable numbers. Anchor at the exact start instead.
  const origin = start, valueAtOrigin = addScaled(anchor, meanY - scaledSlope * meanX, magnitude);
  const intercept = addScaled(valueAtOrigin, -slope, origin);
  if (![slope, intercept, origin, valueAtOrigin].every(Number.isFinite)) throw new Error("The observed regression line exceeds the supported numeric range.");
  const trend: ObservedTrend = { method: "ordinary-least-squares", slope, intercept, origin, valueAtOrigin, start, end, observationRmse: 0 };
  trend.observationRmse = rootMeanSquaredGap(points.map(point => trendValue(trend, point.time)), points.map(point => point.value));
  return trend;
}

/** Include exact observation endpoints even when neither lies on the model grid. */
export function regressionCurve(trend: ObservedTrend, modelTimes: number[]): RegressionCurve {
  if (modelTimes.some((time, index) => !Number.isFinite(time) || (index > 0 && time <= modelTimes[index - 1]))) throw new Error("Model sample times must be finite and strictly increasing.");
  const times = [trend.start, ...modelTimes.filter(time => time > trend.start && time < trend.end), trend.end];
  return { ...trend, times, values: times.map(time => trendValue(trend, time)) };
}

/** Trapezoidal weights measure the gap over time rather than counting short endpoint segments equally. */
export function regressionTimeWeights(times: number[]): number[] {
  const duration = times.at(-1)! - times[0];
  if (times.length < 2 || !Number.isFinite(duration) || !(duration > 0) || times.some((time, index) => !Number.isFinite(time) || (index > 0 && time <= times[index - 1]))) throw new Error("Regression sample times must be finite and strictly increasing.");
  return times.map((time, index) => ((index ? (time - times[index - 1]) / duration : 0) + (index < times.length - 1 ? (times[index + 1] - time) / duration : 0)) / 2);
}

export function rootMeanSquaredGap(predictions: number[], targets: number[], weights?: number[]): number {
  if (!predictions.length || predictions.length !== targets.length || predictions.some(value => !Number.isFinite(value)) || targets.some(value => !Number.isFinite(value))) throw new Error("Fitting samples must be nonempty, finite and have matching lengths.");
  if (weights && (weights.length !== predictions.length || weights.some(value => !Number.isFinite(value) || value < 0) || !weights.some(value => value > 0))) throw new Error("Fitting weights must match the samples, be finite and nonnegative, and have positive total weight.");
  const differences = predictions.map((value, index) => value - targets[index]);
  const finiteDifferences = differences.every(Number.isFinite);
  const magnitude = finiteDifferences ? maximumMagnitude(differences) : Math.max(maximumMagnitude(predictions), maximumMagnitude(targets));
  if (magnitude === 0) return 0;
  const maxWeight = weights ? maximumMagnitude(weights) : 1;
  const scaledWeights = weights?.map(weight => weight / maxWeight);
  const totalWeight = scaledWeights ? sum(scaledWeights) : predictions.length;
  const squared = differences.map((value, index) => {
    const scaled = finiteDifferences ? value / magnitude : predictions[index] / magnitude - targets[index] / magnitude;
    return (scaledWeights?.[index] ?? 1) * scaled ** 2;
  });
  const error = magnitude * Math.sqrt(sum(squared) / totalWeight);
  if (!Number.isFinite(error)) throw new Error("The fitting error exceeds the supported numeric range.");
  return error;
}
