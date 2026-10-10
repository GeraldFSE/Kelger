import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { isStatefulFunction, parseExpression, type Expression } from "@/lib/equation";

type Dimension = Record<string, number>;
/**
 * `mismatch` and `lookup` are what Vensim's Units Check reports: listed, but the
 * model still runs. Only units Kelger cannot read (`unreadable`, `time`) block a run.
 */
export type UnitIssueKind = "missing" | "unreadable" | "time" | "scaling" | "mismatch" | "lookup";
export type UnitIssue = { severity: "error" | "warning"; kind: UnitIssueKind; message: string; nodeIds: string[]; linkIds: string[] };
// Only the project's time-unit setting accepts plurals. Inside unit strings Vensim's Units Check is exact apart from case:
// "Contacts" is not "Contact" and "Months" is not "Month" (checked in Vensim PLE 10.4.0).
const aliases: Record<string, string> = { days: "day", weeks: "week", years: "year", months: "month", hours: "hour", minutes: "minute", seconds: "second" };
const times = new Set(["day", "week", "year", "month", "hour", "minute", "second", "time"]);
const DIMENSIONLESS = new Set(["1", "dmnl", "dimensionless"]);
const key = (name: string) => name.trim().replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
const clean = (d: Dimension): Dimension => Object.fromEntries(Object.entries(d).filter(([, n]) => Math.abs(n) > 1e-10));
const same = (a: Dimension, b: Dimension) => JSON.stringify(Object.entries(clean(a)).sort()) === JSON.stringify(Object.entries(clean(b)).sort());
const combine = (a: Dimension, b: Dimension, sign = 1) => {
  const result = { ...a };
  for (const [unit, power] of Object.entries(b)) result[unit] = (result[unit] ?? 0) + sign * power;
  return clean(result);
};

/** Writes a derived dimension the way learners declare units: `people/month`, `dmnl`. */
export function formatDimension(dim: Dimension): string {
  const entries = Object.entries(clean(dim)).sort(([a], [b]) => a.localeCompare(b));
  const part = (list: Array<[string, number]>) => list.map(([unit, power]) => (Math.abs(power) === 1 ? unit : `${unit}^${Math.abs(power)}`)).join("*");
  const top = entries.filter(([, power]) => power > 0), bottom = entries.filter(([, power]) => power < 0);
  if (!top.length && !bottom.length) return "dmnl";
  return `${top.length ? part(top) : "1"}${bottom.length ? `/${bottom.length > 1 ? `(${part(bottom)})` : part(bottom)}` : ""}`;
}

/** Length of each time unit in seconds, for scaling a rate declared per month into a model that runs in years. */
export const TIME_UNIT_SECONDS: Record<string, number> = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 31556952 / 12, year: 31556952 };

export function normalizeTimeUnit(unit: string | undefined): string | null {
  const text = unit?.trim().toLowerCase();
  if (!text) return null;
  const name = aliases[text] ?? text;
  return times.has(name) ? name : null;
}

/** The time token (and its exponent) in a dimension, if any; `time` itself is the model's own unit. */
export function timeTokenOf(dim: Dimension): { unit: string; exponent: number } | null {
  for (const [unit, exponent] of Object.entries(dim)) if (times.has(unit) && unit !== "time") return { unit, exponent };
  return null;
}

/**
 * Factor that converts a value declared in `declaredUnits` into the model's
 * time unit: units/month in a yearly model → 12; a delay of months → 1/12.
 * Null when the units carry no time, already use the model's unit, or cannot
 * be parsed; throws like `parseUnits` on malformed strings.
 */
export function timeScaleFactor(declaredUnits: string | undefined, modelTimeUnit: string | undefined): number | null {
  const model = normalizeTimeUnit(modelTimeUnit);
  if (!model || !declaredUnits?.trim() || model === "time") return null;
  const token = timeTokenOf(parseUnits(declaredUnits));
  if (!token || token.unit === model) return null;
  return (TIME_UNIT_SECONDS[model] / TIME_UNIT_SECONDS[token.unit]) ** -token.exponent;
}

/** Replaces any time token in a dimension by the model's, so scaled quantities compare like-for-like. */
function retime(dim: Dimension, selectedTime: string): Dimension {
  const token = timeTokenOf(dim);
  if (!token || token.unit === selectedTime) return dim;
  const { [token.unit]: exponent, ...rest } = dim;
  return clean({ ...rest, [selectedTime]: (rest[selectedTime] ?? 0) + exponent });
}

/**
 * Units are parsed exactly, as Vensim does: case-insensitive, `*`, `/`,
 * integer `^` powers and parentheses (`people/(month*contact)`); `1`, `dmnl`
 * and `dimensionless` are dimensionless. Time scaling between units happens
 * only where a rate changes a stock or a delay time is read.
 */
export function parseUnits(units: string): Dimension {
  const text = units.trim().toLowerCase();
  if (DIMENSIONLESS.has(text)) return {};
  const tokens = text.match(/[a-z_$][a-z0-9_$]*|[*/^()]|-?\d+/g) ?? [];
  if (!tokens.length || tokens.join("") !== text.replace(/\s/g, "")) throw new Error("Use units such as kg, kg/day, people/year or 1/year");
  let index = 0;
  const atom = (): Dimension => {
    const token = tokens[index++];
    if (token === "(") {
      const inner = term();
      if (tokens[index++] !== ")") throw new Error("Invalid units: unbalanced parentheses");
      return inner;
    }
    if (token === undefined || !/^(1|[a-z_$][a-z0-9_$]*)$/.test(token)) throw new Error("Invalid units");
    return DIMENSIONLESS.has(token) ? {} : { [token]: 1 };
  };
  const factor = (): Dimension => {
    const base = atom();
    if (tokens[index] !== "^") return base;
    const power = Number(tokens[index + 1]);
    if (!Number.isInteger(power)) throw new Error("Unit powers must be integers");
    index += 2;
    return Object.fromEntries(Object.entries(base).map(([unit, exponent]) => [unit, exponent * power]));
  };
  const term = (): Dimension => {
    let result = factor();
    while (tokens[index] === "*" || tokens[index] === "/") {
      const sign = tokens[index++] === "/" ? -1 : 1;
      result = combine(result, factor(), sign);
    }
    return result;
  };
  const result = term();
  if (index !== tokens.length) throw new Error("Invalid units");
  return clean(result);
}

export function checkModelDimensions(nodes: GraphNode[], edges: GraphEdge[], timeUnit?: string): UnitIssue[] {
  const issues: UnitIssue[] = [];
  const entities = [...nodes.filter((n) => n.kind !== "cloud" && n.kind !== "loop" && n.kind !== "shadow"), ...edges.filter((e) => e.kind === "flow")];
  const units = new Map<string, Dimension>();
  const usedTimes = new Set<string>();
  const target = (id: string) => ({ nodeIds: nodes.some((n) => n.id === id) ? [id] : [], linkIds: edges.some((e) => e.id === id) ? [id] : [] });
  for (const entity of entities) {
    if (!entity.units?.trim()) { issues.push({ severity: "warning", kind: "missing", message: `${entity.label || "Flow"}: units are missing; dimensional checking is incomplete.`, ...target(entity.id) }); continue; }
    try {
      const dim = parseUnits(entity.units);
      units.set(key(entity.id), dim); units.set(key(entity.label ?? entity.id), dim);
      for (const name of Object.keys(dim)) if (times.has(name)) usedTimes.add(name);
    } catch (error) { issues.push({ severity: "error", kind: "unreadable", message: `${entity.label}: ${String(error instanceof Error ? error.message : error)}`, ...target(entity.id) }); }
  }
  const selectedTime = timeUnit?.trim() ? (aliases[timeUnit.trim().toLowerCase()] ?? timeUnit.trim().toLowerCase()) : [...usedTimes][0] ?? "time";
  if (!times.has(selectedTime)) issues.push({ severity: "error", kind: "time", message: "Time unit must be second, minute, hour, day, week, month, year or time.", nodeIds: [], linkIds: [] });
  // Scaling happens in the engine only when the project chose its time unit; an inferred unit cannot scale anything.
  const scalingActive = Boolean(normalizeTimeUnit(timeUnit)) && selectedTime !== "time";
  const offUnits = [...usedTimes].filter((t) => t !== selectedTime);
  if (offUnits.length && scalingActive) {
    issues.push({ severity: "warning", kind: "scaling", message: `Some values use ${offUnits.map((unit) => `${unit}s`).join(" and ")}. Kelger converts stock-flow rates and delay times to ${selectedTime}s. Keep time units consistent within each equation.`, nodeIds: [], linkIds: [] });
  } else if (offUnits.length) {
    issues.push({ severity: "error", kind: "time", message: `Mixed time units: use ${selectedTime} consistently, or choose the model's time unit in the project settings so rates can be scaled.`, nodeIds: [], linkIds: [] });
  }
  const time = { [selectedTime]: 1 };
  for (const name of ["time", "dt", "time_step", "initial_time", "final_time", "saveper"]) units.set(name, time);

  const requireSame = (a: Dimension | null, b: Dimension | null) => {
    if (a && b && !same(a, b)) throw new Error(`cannot combine ${formatDimension(a)} with ${formatDimension(b)} in this equation`);
    return a ?? b;
  };
  let lookupInputs: Dimension[] = [];
  function infer(tree: Expression): Dimension | null {
    // Bare numerical constants take the units of their context. For auditable
    // models use named parameters with declared units instead of magic numbers.
    if (tree.kind === "number") return null;
    if (tree.kind === "name") return units.get(tree.name) ?? null;
    if (tree.kind === "binary") {
      const a = infer(tree.left), b = infer(tree.right);
      if (["+", "-", "<", ">", "<=", ">=", "=", "<>"].includes(tree.op)) {
        const d = requireSame(a, b);
        return ["+", "-"].includes(tree.op) ? d : {};
      }
      if (tree.op === "^") {
        requireSame(b, {});
        if (a && Object.keys(a).length && tree.right.kind !== "number") throw new Error("Dimensioned powers require a constant exponent");
        return a ? Object.fromEntries(Object.entries(a).map(([u, p]) => [u, p * (tree.right.kind === "number" ? tree.right.value : 1)])) : null;
      }
      // As in Vensim, a bare number in a product or quotient is dimensionless: `Stock / 0.3` keeps the stock's units.
      return a || b ? combine(a ?? {}, b ?? {}, tree.op === "/" ? -1 : 1) : null;
    }
    const args = tree.args.map(infer), [a, b, c, d] = args;
    if (["IF", "IF_THEN_ELSE"].includes(tree.name)) { requireSame(a, {}); return requireSame(b, c); }
    // Level-based functions return the input's units; the delay time is a time and any initial value matches the input.
    // A delay time may be declared in any time unit; the engine scales it into the model's.
    if (isStatefulFunction(tree.name)) { requireSame(b && scalingActive ? retime(b, selectedTime) : b, time); return requireSame(a, c ?? null); }
    if (tree.name === "ZIDZ") return a || b ? combine(a ?? {}, b ?? {}, -1) : null;
    if (tree.name === "XIDZ") return requireSame(a || b ? combine(a ?? {}, b ?? {}, -1) : null, c);
    if (tree.name === "POWER") {
      requireSame(b, {});
      if (a && Object.keys(a).length && tree.args[1].kind !== "number") throw new Error("Dimensioned powers require a constant exponent");
      return a ? Object.fromEntries(Object.entries(a).map(([u, p]) => [u, p * (tree.args[1].kind === "number" ? tree.args[1].value : 1)])) : null;
    }
    if (tree.name === "PULSE_TRAIN") { for (const arg of [a, b, c, d]) requireSame(arg, time); return {}; }
    if (tree.name === "LOG") { for (const arg of args) requireSame(arg, {}); return {}; }
    if (["MIN", "MAX"].includes(tree.name)) return args.reduce(requireSame, null);
    if (tree.name === "ABS") return a;
    if (tree.name === "SQRT") return a ? Object.fromEntries(Object.entries(a).map(([u, p]) => [u, p / 2])) : null;
    if (tree.name === "STEP") { requireSame(b, time); return a; }
    if (tree.name === "PULSE") { requireSame(a, time); requireSame(b, time); return {}; }
    if (tree.name === "RAMP") { requireSame(b, time); requireSame(c, time); return a ? combine(a, time) : null; }
    if (tree.name === "LOOKUP") {
      const n = (args.length - 1) / 2;
      // Vensim warns (it does not stop) when a lookup reads a dimensioned input, such as WITH LOOKUP(Time, …).
      if (a && Object.keys(a).length) lookupInputs.push(a);
      for (const x of args.slice(1, n + 1)) requireSame(a, x);
      return args.slice(n + 1).reduce(requireSame, null);
    }
    requireSame(a, {}); return {};
  }
  for (const entity of entities) {
    if (!entity.equation?.trim()) continue;
    let tree: Expression;
    // A syntax error is reported by the equation diagnostics; here we only judge dimensions.
    try { tree = parseExpression(entity.equation); } catch { continue; }
    lookupInputs = [];
    try {
      const derived = infer(tree);
      const declared = units.get(key(entity.id)) ?? null;
      // A stock's INTEG equation is a rate: its units are the stock's units per time (any declared time unit is accepted after scaling).
      const isStock = "kind" in entity && entity.kind === "stock";
      const expected = isStock && declared ? combine(declared, time, -1) : declared;
      const actual = derived && isStock && scalingActive ? retime(derived, selectedTime) : derived;
      if (actual && expected && !same(actual, expected)) {
        const label = entity.label?.trim() || "Flow";
        const declaredText = isStock ? `${entity.units?.trim()}/${selectedTime}` : entity.units?.trim();
        throw new Error(isStock ? `the flows into ${label} work out to ${formatDimension(actual)}, but ${label} needs ${declaredText}` : `the equation works out to ${formatDimension(actual)}, but the units are ${declaredText}`);
      }
    } catch (error) {
      // Checked the way units are derived by hand, and reported like Vensim's Units Check: the model still runs.
      issues.push({ severity: "warning", kind: "mismatch", message: `${entity.label?.trim() || "Flow"}: ${error instanceof Error ? error.message : "invalid equation units"}.`, ...target(entity.id) });
    }
    for (const input of lookupInputs) {
      issues.push({ severity: "warning", kind: "lookup", message: `${entity.label?.trim() || "Flow"}: the lookup reads an input in ${formatDimension(input)}; lookups usually take a dimensionless input (Vensim warns about this too).`, ...target(entity.id) });
    }
  }
  for (const edge of edges) {
    const source = nodes.find((n) => n.id === edge.from), dest = nodes.find((n) => n.id === edge.to);
    const flowId = edge.kind === "flow" ? edge.id : source?.kind === "flow" ? source.id : dest?.kind === "flow" ? dest.id : null;
    if (!flowId) continue;
    const flow = edge.kind === "flow" ? edge : nodes.find((n) => n.id === flowId);
    for (const stock of [source, dest].filter((n) => n?.kind === "stock")) {
      const stockDim = units.get(key(stock!.id)), rateDim = units.get(key(flowId));
      // A rate declared per month still matches a stock in a yearly model: it is scaled when it changes the stock.
      if (stockDim && rateDim && !same(combine(scalingActive ? retime(rateDim, selectedTime) : rateDim, time), stockDim)) {
        const flowLabel = flow?.label?.trim() || "Flow";
        issues.push({ severity: "warning", kind: "mismatch", message: `${flowLabel}: units “${flow?.units?.trim()}” do not match ${stock!.label} (“${stock!.units?.trim()}”). A flow into or out of ${stock!.label} needs ${stock!.units?.trim()}/${selectedTime}.`, nodeIds: [stock!.id], linkIds: [edge.id] });
      }
    }
  }
  return issues;
}
