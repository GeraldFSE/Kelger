type ChartValuePoint = { time: number; value: number; end?: number };
type ChartValueSeries = { points: readonly ChartValuePoint[]; markers?: readonly ChartValuePoint[] };

function niceStep(value: number) {
  const power = 10 ** Math.floor(Math.log10(value));
  const scaled = value / power;
  return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10) * power;
}

/** A padded, readable vertical range for the currently visible chart series and time window. */
export function chartValueDomain(series: readonly ChartValueSeries[], timeWindow: [number, number]): [number, number] {
  const [from, to] = timeWindow;
  const values = series.flatMap(line => [...line.points, ...(line.markers ?? [])]
    .filter(point => point.time >= from && point.time <= to)
    .map(point => point.value))
    .filter(Number.isFinite);
  if (!values.length) return [0, 1];

  const { min: dataMin, max: dataMax } = values.reduce(
    (bounds, value) => ({ min: Math.min(bounds.min, value), max: Math.max(bounds.max, value) }),
    { min: Infinity, max: -Infinity },
  );
  const spread = dataMax - dataMin;
  const padding = spread > 0 ? spread * 0.06 : Math.max(Math.abs(dataMin) * 0.06, 1);
  let low = dataMin - padding, high = dataMax + padding;

  // Keep a meaningful zero baseline when the data actually approaches zero.
  if (dataMin >= 0 && dataMin <= Math.max(spread, 1) * 0.08) low = 0;
  if (dataMax <= 0 && Math.abs(dataMax) <= Math.max(spread, 1) * 0.08) high = 0;

  const step = niceStep((high - low) / 4);
  return [Math.floor(low / step) * step, Math.ceil(high / step) * step];
}
