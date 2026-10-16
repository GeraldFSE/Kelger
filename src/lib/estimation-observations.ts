import { chartValues, type ChartVariable } from "@/lib/chart-variables";
import { formatDimension, parseUnits, timeScaleFactor, timeTokenOf } from "@/lib/dimensions";
import type { SimulationResult, SimulationSettings } from "@/lib/simulation";

export type Measurement = "point" | "rate" | "total" | "average";
export type ObservationRow = { time: string; end: string; value: string };
export type ObservationSeries = {
  id: string;
  targetId: string;
  measurement: Measurement;
  units: string;
  rows: ObservationRow[];
  weight: string;
  /** Empty means RMS magnitude of the observations, with 1 for an all-zero series. */
  scale: string;
};
export type Observation = { time: number; end?: number; value: number; row: number };
export type PreparedSeries = { source: ObservationSeries; target: ChartVariable; observations: Observation[]; weight: number; scale: number };
export type ObservationError = { seriesId: string; row?: number; field?: keyof ObservationRow; message: string };
export const MAX_OBSERVATIONS = 10_000;

export function measurementUnits(target: ChartVariable, measurement: Measurement): string {
  if (measurement !== "total" || !target.units) return target.units ?? "";
  const dim = parseUnits(target.units);
  const token = timeTokenOf(dim);
  const unit = token?.unit ?? (dim.time ? "time" : undefined);
  if (!unit || dim[unit] !== -1) throw new Error("Interval totals need flow units such as people/month.");
  const rest = { ...dim }; delete rest[unit];
  return formatDimension(rest);
}

export function prepareObservations(series: ObservationSeries[], targets: ChartVariable[], settings: SimulationSettings) {
  const errors: ObservationError[] = [];
  const prepared: PreparedSeries[] = [];
  const ids = new Set<string>();
  let count = 0;
  for (const source of series) {
    const add = (message: string, row?: number, field?: keyof ObservationRow) => errors.push({ seriesId: source.id, message, row, field });
    if (!source.id || ids.has(source.id)) add("Each observation series needs a unique ID.");
    ids.add(source.id);
    const target = targets.find(t => t.id === source.targetId);
    if (!target) { add("This model element was deleted. Choose another target."); continue; }
    if (!(["point", "rate", "total", "average"] as string[]).includes(source.measurement) || (target.kind === "flow" ? source.measurement === "point" : source.measurement !== "point")) {
      add("Choose a measurement type supported by this target."); continue;
    }
    try {
      const expected = measurementUnits(target, source.measurement);
      if (source.units.trim().toLowerCase() !== expected.trim().toLowerCase()) add(`Use the target's units: ${expected || "unspecified"}.`);
    } catch (error) { add((error as Error).message); }
    const weight = Number(source.weight), overrideScale = source.scale.trim() ? Number(source.scale) : null;
    if (!source.weight.trim() || !Number.isFinite(weight) || weight <= 0) add("Weight must be greater than zero.");
    if (overrideScale !== null && (!Number.isFinite(overrideScale) || overrideScale <= 0)) add("Scale must be greater than zero.");
    const observations: Observation[] = [];
    const seen = new Set<string>();
    source.rows.forEach((row, index) => {
      if (!row.value.trim()) return; // Missing observations never mean zero.
      const time = Number(row.time), end = Number(row.end), value = Number(row.value);
      if (!row.time.trim() || !Number.isFinite(time)) add("Enter a numeric time.", index, "time");
      else if (time < settings.initialTime || time > settings.finalTime) add(`Time is outside the simulation window. Use ${settings.initialTime}–${settings.finalTime}${settings.timeUnit ? ` ${settings.timeUnit}` : ""}.`, index, "time");
      if (!Number.isFinite(value)) add("Enter a finite observed value.", index, "value");
      const interval = source.measurement === "total" || source.measurement === "average";
      if (interval && (!row.end.trim() || !Number.isFinite(end) || end <= time || end > settings.finalTime)) add("End must follow start and be inside the simulation window.", index, "end");
      const key = interval ? `${time}:${end}` : String(time);
      if (seen.has(key)) add("This time or interval is repeated in this series.", index, "time");
      seen.add(key);
      observations.push({ time, ...(interval ? { end } : {}), value, row: index });
    });
    if (!observations.length) add("Enter at least one observed value.");
    count += observations.length;
    // RMS computed without squaring large raw values to avoid overflow.
    const magnitude = Math.max(0, ...observations.map(o => Math.abs(o.value)));
    const scale = overrideScale ?? (magnitude > 0 ? Math.max(Number.MIN_VALUE, magnitude * Math.sqrt(observations.reduce((sum, o) => sum + (o.value / magnitude) ** 2, 0) / observations.length)) : 1);
    prepared.push({ source, target, observations, weight, scale });
  }
  if (!series.length) errors.push({ seriesId: "", message: "Add at least one observed series." });
  if (count > MAX_OBSERVATIONS) errors.push({ seriesId: "", message: `Use at most ${MAX_OBSERVATIONS.toLocaleString()} observations.` });
  return { prepared, errors };
}

/** Evaluate points by linear interpolation; integrate the engine's left-held Euler rates. */
export function predictObservations(run: SimulationResult, series: PreparedSeries): number[] {
  const values = chartValues(run, series.target);
  const times = run.points.map(p => p.time);
  if (!values || !times.length || values.some(v => !Number.isFinite(v))) throw new Error(`${series.target.label} was not computed.`);
  if (run.settings.savePer !== run.settings.timeStep) throw new Error("Estimation needs every integration step saved.");
  const indexAt = (time: number) => {
    if (time < times[0] || time > times[times.length - 1]) throw new Error("Observation is outside the simulation output.");
    let lo = 0, hi = times.length - 1;
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (times[mid] <= time) lo = mid; else hi = mid - 1; }
    return lo;
  };
  const at = (time: number) => {
    const i = indexAt(time);
    if (i === times.length - 1 || times[i] === time) return values[i];
    const fraction = (time - times[i]) / (times[i + 1] - times[i]);
    const left = values[i], right = values[i + 1];
    // Opposite finite endpoints can have an infinite difference; their interpolant is still finite.
    return Math.sign(left) === Math.sign(right) ? left + (right - left) * fraction : (1 - fraction) * left + fraction * right;
  };
  const interval = series.source.measurement === "total" || series.source.measurement === "average";
  if (!interval) return series.observations.map(o => at(o.time));
  // An average is expressed in the original rate units; totals use the model time conversion.
  const factor = series.source.measurement === "total" ? timeScaleFactor(series.target.units, run.settings.timeUnit) ?? 1 : 1;
  const accumulated = [0];
  for (let i = 0; i < times.length - 1; i++) accumulated.push(accumulated[i] + (times[i + 1] - times[i]) * values[i]);
  const integralAt = (time: number) => { const i = indexAt(time); return accumulated[i] + (time - times[i]) * values[i]; };
  return series.observations.map(o => {
    const total = integralAt(o.end!) - integralAt(o.time);
    return series.source.measurement === "average" ? total / (o.end! - o.time) : total * factor;
  });
}

/** RFC-style quoted CSV, or tab-separated spreadsheet clipboard data. No evaluation of formulas. */
export function parseObservationTable(text: string): string[][] {
  if (text.length > 2_000_000) throw new Error("Use a data file smaller than 2 MB.");
  let inQuotes = false, tabs = 0, commas = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') { if (inQuotes && text[i + 1] === '"') i++; else inQuotes = !inQuotes; }
    else if (!inQuotes) { if (text[i] === "\n" || text[i] === "\r") break; if (text[i] === "\t") tabs++; if (text[i] === ",") commas++; }
  }
  const delimiter = tabs > commas ? "\t" : ",";
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"') {
      if (quoted && source[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (c === delimiter || c === "\n" || c === "\r")) {
      row.push(cell.trim()); cell = "";
      if (c !== delimiter) { if (row.some(v => v)) rows.push(row); row = []; if (c === "\r" && source[i + 1] === "\n") i++; }
    } else cell += c;
  }
  if (quoted) throw new Error("The data contains an unclosed quoted cell.");
  row.push(cell.trim()); if (row.some(v => v)) rows.push(row);
  if (rows.length > MAX_OBSERVATIONS + 1) throw new Error("Too many data rows.");
  if (!rows.length) throw new Error("The table is empty.");
  return rows;
}

export function mapObservationTable(table: string[][], columns: { time: number; value: number; end?: number }, header: boolean): ObservationRow[] {
  const selected = [columns.time, columns.value, ...(columns.end === undefined ? [] : [columns.end])];
  if (new Set(selected).size !== selected.length || selected.some(c => !Number.isInteger(c) || c < 0)) throw new Error("Choose a different column for each field.");
  return table.slice(header ? 1 : 0).map(row => ({ time: row[columns.time] ?? "", end: columns.end === undefined ? "" : row[columns.end] ?? "", value: row[columns.value] ?? "" }));
}
