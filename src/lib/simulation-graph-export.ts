import { chartValues, defaultChartSelection, type ChartVariable } from "@/lib/chart-variables";
import { buildStockChartLines } from "@/lib/simulation-chart-lines";
import type { SimulationRun } from "@/lib/simulation-runs";

export type SimulationGraph = { run: SimulationRun; variables: ChartVariable[]; title: string };

/** A failed run or qualitative replay must not replace the last exportable Simulate result. */
export function rememberSimulationGraph(previous: SimulationGraph | null, candidate: SimulationGraph): SimulationGraph | null {
  const { run } = candidate;
  return run.kind === "base" && run.mode === "sfd" && !run.errors.length && run.points.length > 0
    && run.points.every(point => Number.isFinite(point.time))
    && run.series.some(series => series.kind === "stock" && series.values.length === run.points.length && series.values.every(Number.isFinite))
    ? candidate : previous;
}

export function simulationGraphVariables(graph: SimulationGraph, selection: string[] | null) {
  const ids = selection ?? defaultChartSelection(graph.variables);
  return ids.flatMap(id => {
    const variable = graph.variables.find(option => option.id === id);
    const values = variable ? chartValues(graph.run, variable) : null;
    return variable && values?.length === graph.run.points.length && values.every(Number.isFinite) ? [variable] : [];
  });
}

const escapeXml = (value: string) => value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character]!);
const coordinate = (value: number) => Number(value.toFixed(3));
const tick = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 });
const wrap = (text: string) => text.match(/.{1,100}(?:\s|$)|.{1,100}/g)?.map(line => line.trim()) ?? [""];

/** Standalone SVG with no scripts, external assets, equations or account identity. */
export function createSimulationGraphSvg(graph: SimulationGraph, selection: string[] | null = null): string {
  if (rememberSimulationGraph(null, graph) === null) throw new Error("Run a successful Simulate before exporting its graph.");
  const variables = simulationGraphVariables(graph, selection);
  if (!variables.length) throw new Error("Select at least one variable in the simulation results before exporting.");
  const { run } = graph;
  const lines = buildStockChartLines([run], variables);
  const width = 960, left = 90, right = 30, top = 110, plotHeight = 340, plotWidth = width - left - right;
  const start = run.points[0].time, end = run.points.at(-1)!.time;
  const duration = end > start ? end - start : 1;
  let min = 0, max = 1;
  for (const { series } of lines) for (const value of series.values) { min = Math.min(min, value); max = Math.max(max, value); }
  // Normalising first keeps the chart finite even for very large positive and negative values.
  const magnitude = Math.max(Math.abs(min), Math.abs(max), 1);
  const low = min / magnitude, high = max / magnitude, range = high - low;
  const x = (time: number) => coordinate(left + (time - start) / duration * plotWidth);
  const y = (value: number) => coordinate(top + plotHeight - (value / magnitude - low) / range * plotHeight);
  const legend = lines.map(line => ({ ...line, labels: wrap(`${line.series.label}${line.series.units ? ` (${line.series.units})` : ""}`) }));
  const titleLines = wrap(graph.title || "Simulation");
  const title = titleLines[0];
  let legendY = top + plotHeight + 76;
  const legendSvg = legend.map(line => {
    const firstY = legendY;
    const text = line.labels.map(label => { const markup = `<text x="${left + 36}" y="${legendY}" font-size="14">${escapeXml(label)}</text>`; legendY += 20; return markup; }).join("");
    legendY += 8;
    return `<g><line x1="${left}" x2="${left + 24}" y1="${firstY - 5}" y2="${firstY - 5}" stroke="${line.color}" stroke-width="2"/>${text}</g>`;
  }).join("");
  const grid = Array.from({ length: 5 }, (_, index) => {
    const fraction = index / 4, gridY = top + plotHeight * fraction;
    const value = (high - range * fraction) * magnitude;
    const time = start + duration * fraction;
    return `<g><line x1="${left}" x2="${width - right}" y1="${gridY}" y2="${gridY}" stroke="#e5e5e5"/><text x="${left - 10}" y="${gridY + 4}" text-anchor="end" font-size="12" fill="#666">${escapeXml(tick.format(value))}</text><text x="${left + plotWidth * fraction}" y="${top + plotHeight + 24}" text-anchor="middle" font-size="12" fill="#666">${escapeXml(tick.format(time))}</text></g>`;
  }).join("");
  const paths = lines.map(({ series, color }) => `<path aria-label="${escapeXml(series.label)}" d="${series.values.map((value, index) => `${index ? "L" : "M"}${x(run.points[index].time)},${y(value)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="2"/>`).join("");
  const metadata = `Simulate · Revision ${run.modelRevision} · ${run.occurredAt}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${legendY + 24}" viewBox="0 0 ${width} ${legendY + 24}" role="img" aria-labelledby="title description">
<title id="title">${escapeXml(graph.title || "Simulation")} — simulation graph</title>
<desc id="description">${escapeXml(metadata)}. ${escapeXml(variables.map(variable => variable.label).join(", "))} over time.</desc>
<rect width="100%" height="100%" fill="#fff"/>
<g font-family="Arial, sans-serif" fill="#111"><text x="${left}" y="34" font-size="20" font-weight="600">${escapeXml(title)}</text>
<text x="${left}" y="58" font-size="12" fill="#666">${escapeXml(metadata)}</text>
<text x="${left}" y="82" font-size="12" fill="#666">Time step ${run.settings.timeStep} · Save interval ${run.settings.savePer}</text>
${grid}<g>${paths}</g>
<text x="${left + plotWidth / 2}" y="${top + plotHeight + 50}" text-anchor="middle" font-size="14">Time${run.settings.timeUnit ? ` (${escapeXml(run.settings.timeUnit)})` : ""}</text>
${legendSvg}</g></svg>`;
}
