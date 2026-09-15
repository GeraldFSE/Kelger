import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { isStatefulFunction, parseExpression, type Expression } from "@/lib/equation";

type Dimension = Record<string, number>;
export type UnitIssue = { severity: "error" | "warning"; message: string; nodeIds: string[]; linkIds: string[] };
const aliases: Record<string, string> = { days: "day", weeks: "week", years: "year", months: "month", hours: "hour", minutes: "minute", seconds: "second", kilograms: "kg", kilogram: "kg", dollars: "dollar", persons: "people", person: "people", dimensionless: "dmnl" };
const times = new Set(["day", "week", "year", "month", "hour", "minute", "second", "time"]);
const key = (name: string) => name.trim().replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
const clean = (d: Dimension): Dimension => Object.fromEntries(Object.entries(d).filter(([, n]) => Math.abs(n) > 1e-10));
const same = (a: Dimension, b: Dimension) => JSON.stringify(Object.entries(clean(a)).sort()) === JSON.stringify(Object.entries(clean(b)).sort());
const combine = (a: Dimension, b: Dimension, sign = 1) => {
  const result = { ...a };
  for (const [unit, power] of Object.entries(b)) result[unit] = (result[unit] ?? 0) + sign * power;
  return clean(result);
};

/** Deliberately no implicit conversion: use one time scale throughout the model. */
export function parseUnits(units: string): Dimension {
  const text = units.trim().toLowerCase();
  if (["1", "dmnl", "dimensionless"].includes(text)) return {};
  const tokens = text.match(/[a-z_$][a-z0-9_$]*|[*/^]|-?\d+/g) ?? [];
  if (tokens.join("") !== text.replace(/\s/g, "")) throw new Error("Use units such as kg, kg/day, people/year or 1/year");
  const result: Dimension = {};
  let sign = 1, expectUnit = true;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === "*" || token === "/") {
      if (expectUnit) throw new Error("Invalid units");
      sign = token === "/" ? -1 : 1; expectUnit = true; continue;
    }
    if (!expectUnit || !/^(1|[a-z_$][a-z0-9_$]*)$/.test(token)) throw new Error("Invalid units");
    const unit = aliases[token] ?? token;
    let power = 1;
    if (tokens[i + 1] === "^") { power = Number(tokens[i + 2]); if (!Number.isInteger(power)) throw new Error("Unit powers must be integers"); i += 2; }
    if (unit !== "1" && unit !== "dmnl") result[unit] = (result[unit] ?? 0) + sign * power;
    expectUnit = false;
  }
  if (expectUnit) throw new Error("Invalid units");
  return clean(result);
}

export function checkModelDimensions(nodes: GraphNode[], edges: GraphEdge[], timeUnit?: string): UnitIssue[] {
  const issues: UnitIssue[] = [];
  const entities = [...nodes.filter((n) => n.kind !== "cloud" && n.kind !== "loop"), ...edges.filter((e) => e.kind === "flow")];
  const units = new Map<string, Dimension>();
  const usedTimes = new Set<string>();
  const target = (id: string) => ({ nodeIds: nodes.some((n) => n.id === id) ? [id] : [], linkIds: edges.some((e) => e.id === id) ? [id] : [] });
  for (const entity of entities) {
    if (!entity.units?.trim()) { issues.push({ severity: "warning", message: `${entity.label || "Flow"}: units are missing; dimensional checking is incomplete.`, ...target(entity.id) }); continue; }
    try {
      const dim = parseUnits(entity.units);
      units.set(key(entity.id), dim); units.set(key(entity.label ?? entity.id), dim);
      for (const name of Object.keys(dim)) if (times.has(name)) usedTimes.add(name);
    } catch (error) { issues.push({ severity: "error", message: `${entity.label}: ${String(error instanceof Error ? error.message : error)}`, ...target(entity.id) }); }
  }
  const selectedTime = timeUnit?.trim() ? (aliases[timeUnit.trim().toLowerCase()] ?? timeUnit.trim().toLowerCase()) : [...usedTimes][0] ?? "time";
  if (!times.has(selectedTime)) issues.push({ severity: "error", message: "Time unit must be second, minute, hour, day, week, month, year or time.", nodeIds: [], linkIds: [] });
  if ([...usedTimes].some((t) => t !== selectedTime)) issues.push({ severity: "error", message: `Mixed time units: use ${selectedTime} consistently. Automatic time-unit conversion is not supported.`, nodeIds: [], linkIds: [] });
  const time = { [selectedTime]: 1 };
  for (const name of ["time", "dt", "time_step", "initial_time", "final_time", "saveper"]) units.set(name, time);

  const requireSame = (a: Dimension | null, b: Dimension | null) => {
    if (a && b && !same(a, b)) throw new Error("Incompatible dimensions in equation");
    return a ?? b;
  };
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
      return a || b ? combine(a ?? {}, b ?? {}, tree.op === "/" ? -1 : 1) : null;
    }
    const args = tree.args.map(infer), [a, b, c, d] = args;
    if (["IF", "IF_THEN_ELSE"].includes(tree.name)) { requireSame(a, {}); return requireSame(b, c); }
    // Level-based functions return the input's units; the delay time is a time and any initial value matches the input.
    if (isStatefulFunction(tree.name)) { requireSame(b, time); return requireSame(a, c ?? null); }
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
    try {
      const derived = infer(tree);
      const declared = units.get(key(entity.id)) ?? null;
      // A stock's INTEG equation is a rate: its units are the stock's units per time.
      const isStock = "kind" in entity && entity.kind === "stock";
      requireSame(derived, isStock && declared ? combine(declared, time, -1) : declared);
    } catch (error) {
      issues.push({ severity: "error", message: `${entity.label}: ${error instanceof Error ? error.message : "Invalid equation units"}.`, ...target(entity.id) });
    }
  }
  for (const edge of edges) {
    const source = nodes.find((n) => n.id === edge.from), dest = nodes.find((n) => n.id === edge.to);
    const flowId = edge.kind === "flow" ? edge.id : source?.kind === "flow" ? source.id : dest?.kind === "flow" ? dest.id : null;
    if (!flowId) continue;
    const flow = edge.kind === "flow" ? edge : nodes.find((n) => n.id === flowId);
    for (const stock of [source, dest].filter((n) => n?.kind === "stock")) {
      const stockDim = units.get(key(stock!.id)), rateDim = units.get(key(flowId));
      if (stockDim && rateDim && !same(combine(rateDim, time), stockDim)) {
        const flowLabel = flow?.label?.trim() || "Flow";
        issues.push({ severity: "error", message: `${flowLabel}: units “${flow?.units?.trim()}” do not match ${stock!.label} (“${stock!.units?.trim()}”). A flow into or out of ${stock!.label} needs ${stock!.units?.trim()}/${selectedTime}.`, nodeIds: [stock!.id], linkIds: [edge.id] });
      }
    }
  }
  return issues;
}
