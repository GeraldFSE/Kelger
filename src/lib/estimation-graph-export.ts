import type { SeriesComparison } from "@/lib/estimation";
import { CHART_COLORS } from "@/lib/simulation-chart-lines";

type Context = { timeUnit?: string; modelRevision: number; occurredAt: string };
const escapeXml = (text: string) => text.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character]!);
const coordinate = (value: number) => Number(value.toFixed(3));
const format = (value: number) => value !== 0 && (Math.abs(value) < 0.001 || Math.abs(value) >= 1e7) ? value.toExponential(3) : new Intl.NumberFormat("en", { maximumSignificantDigits: 5 }).format(value);

/** Full-range, self-contained SVG using the same point/line conventions as Results. */
export function createEstimationGraphSvg(comparison: SeriesComparison, context: Context): string {
  const c = comparison, interval = c.measurement === "total" || c.measurement === "average";
  const [initialColor, observedColor, estimatedColor] = CHART_COLORS;
  if (!c.times.length || !c.times.every(Number.isFinite) || c.baseline.length !== c.times.length || !c.baseline.every(Number.isFinite)
    || (c.fitted && (c.fitted.length !== c.times.length || !c.fitted.every(Number.isFinite)))
    || !c.observations.every(observation => [observation.time, observation.value, observation.baseline].every(Number.isFinite)
      && (observation.fitted === undefined || Number.isFinite(observation.fitted))
      && (!interval || (Number.isFinite(observation.end) && observation.end! > observation.time)))
    || (c.trend && (!c.trend.times.length || c.trend.times.length !== c.trend.values.length || ![...c.trend.times, ...c.trend.values, c.trend.slope, c.trend.intercept].every(Number.isFinite)))) throw new Error("This result does not contain a valid graph to save. Run estimation again.");
  const width = 960, height = 570, left = 90, right = 30, top = c.trend ? 130 : 110, plotHeight = 450 - top, plotWidth = width - left - right;
  const start = c.times[0], end = c.times.at(-1)!;
  const duration = Math.max(end - start, 1e-12);
  const values = interval ? c.observations.flatMap(observation => [observation.value, observation.baseline, ...(observation.fitted === undefined ? [] : [observation.fitted])])
    : [...c.baseline, ...(c.fitted ?? []), ...(c.trend?.values ?? []), ...c.observations.map(observation => observation.value)];
  let min = 0, max = 1;
  for (const value of values) { min = Math.min(min, value); max = Math.max(max, value); }
  const magnitude = Math.max(Math.abs(min), Math.abs(max), 1);
  const low = min / magnitude, high = max / magnitude, range = high - low;
  const x = (time: number) => coordinate(left + (time - start) / duration * plotWidth);
  const y = (value: number) => coordinate(top + plotHeight - (value / magnitude - low) / range * plotHeight);
  const path = (data: number[], times = c.times) => data.map((value, index) => `${index ? "L" : "M"}${x(times[index])},${y(value)}`).join(" ");
  const metadata = `Estimation · Revision ${context.modelRevision} · ${context.occurredAt}`;
  const measurement = interval ? c.measurement === "total" ? " · Interval totals" : " · Interval averages" : "";
  const initialLabel = c.trend ? "Model (initial)" : "Baseline", estimatedLabel = c.trend ? "Model (estimated)" : "Fitted";
  const summary = `${c.units || "Units unspecified"}${measurement} · RMSE${c.trend ? " against observed trend" : ""}: initial ${format(c.baselineRmse)}${c.fittedRmse === undefined ? "" : ` · estimated ${format(c.fittedRmse)}`}`;
  const grid = Array.from({ length: 5 }, (_, index) => {
    const fraction = index / 4, gridY = top + plotHeight * fraction;
    return `<g><line x1="${left}" x2="${width - right}" y1="${gridY}" y2="${gridY}" stroke="#e5e5e5"/><text x="${left - 10}" y="${gridY + 4}" text-anchor="end" font-size="12" fill="#666">${escapeXml(format((high - range * fraction) * magnitude))}</text><text x="${left + plotWidth * fraction}" y="${top + plotHeight + 24}" text-anchor="middle" font-size="12" fill="#666">${escapeXml(format(start + (end - start) * fraction))}</text></g>`;
  }).join("");
  const curves = interval ? c.observations.map(observation => `<line aria-label="Baseline interval" x1="${x(observation.time)}" x2="${x(observation.end!)}" y1="${y(observation.baseline)}" y2="${y(observation.baseline)}" stroke="${initialColor}" stroke-width="2"/>${observation.fitted === undefined ? "" : `<line aria-label="Fitted interval" x1="${x(observation.time)}" x2="${x(observation.end!)}" y1="${y(observation.fitted)}" y2="${y(observation.fitted)}" stroke="${estimatedColor}" stroke-width="2"/>`}`).join("")
    : `<path aria-label="${initialLabel}" d="${path(c.baseline)}" fill="none" stroke="${initialColor}" stroke-width="2"/>${c.trend ? `<path aria-label="Observed" d="${path(c.trend.values, c.trend.times)}" fill="none" stroke="${observedColor}" stroke-width="2"/>` : ""}${c.fitted ? `<path aria-label="${estimatedLabel}" d="${path(c.fitted)}" fill="none" stroke="${estimatedColor}" stroke-width="2"/>` : ""}`;
  const observations = c.observations.map(observation => `<circle cx="${x(interval ? (observation.time + observation.end!) / 2 : observation.time)}" cy="${y(observation.value)}" r="4" fill="#fff" stroke="${observedColor}" stroke-width="2"><title>${escapeXml(`${observation.time}${observation.end === undefined ? "" : `–${observation.end}`}: observed ${format(observation.value)}, baseline ${format(observation.baseline)}${observation.fitted === undefined ? "" : `, fitted ${format(observation.fitted)}`}`)}</title></circle>`).join("");
  const fitted = c.fitted || c.observations.some(observation => observation.fitted !== undefined);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title description">
<title id="title">${escapeXml(c.target.label)} — estimation graph</title>
<desc id="description">${escapeXml(metadata)}. ${c.trend ? "Model (initial), observed least-squares regression with original observations, and model (estimated). Observed trend is limited to the observation time range." : `Observed data, baseline${fitted ? " and fitted model" : ""}.`} Full model time window.</desc>
<rect width="100%" height="100%" fill="#fff"/>
<g font-family="Arial, sans-serif" fill="#111">
<text x="${left}" y="34" font-size="20" font-weight="600">${escapeXml(c.target.label.slice(0, 85))}</text>
<text x="${left}" y="58" font-size="12" fill="#666">${escapeXml(metadata)}</text>
<text x="${left}" y="82" font-size="12" fill="#666">${escapeXml(summary)}</text>
${c.trend ? `<text x="${left}" y="104" font-size="12" fill="#666">${escapeXml(`Observed: y = ${format(c.trend.slope)} × time ${c.trend.intercept < 0 ? "−" : "+"} ${format(Math.abs(c.trend.intercept))} · Original points shown as circles`)}</text>` : ""}
${grid}<g aria-label="Model curves">${curves}</g><g aria-label="Observed data">${observations}</g>
<text x="${left + plotWidth / 2}" y="500" text-anchor="middle" font-size="14">Time${context.timeUnit ? ` (${escapeXml(context.timeUnit)})` : ""}</text>
<g aria-label="Legend"><line x1="90" x2="114" y1="531" y2="531" stroke="${initialColor}" stroke-width="2"/><text x="126" y="536" font-size="14">${initialLabel}</text>
${c.trend ? `<line x1="330" x2="354" y1="531" y2="531" stroke="${observedColor}" stroke-width="2"/>` : ""}<circle cx="342" cy="531" r="4" fill="#fff" stroke="${observedColor}" stroke-width="2"/><text x="366" y="536" font-size="14">Observed</text>
${fitted ? `<line x1="590" x2="614" y1="531" y2="531" stroke="${estimatedColor}" stroke-width="2"/><text x="626" y="536" font-size="14">${estimatedLabel}</text>` : ""}
</g></g></svg>`;
}
