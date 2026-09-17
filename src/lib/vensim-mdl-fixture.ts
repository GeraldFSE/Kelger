import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { evaluateTree, parseExpression } from "@/lib/equation";
import { normalizeIdentifier, type SimulationSettings } from "@/lib/sim-model";

/**
 * Test support: reads the equation section of a Vensim `.mdl` text file into
 * the Studio's graph so reference models simulated in Vensim PLE can be
 * replayed through the engine. This is a fixture reader for verification,
 * not a product import: it handles the plain-text subset used by the course
 * models (INTEG, WITH LOOKUP, quoted names, the `.Control` block) and
 * throws on anything else.
 */

export type MdlEquation = { name: string; expression: string; units: string; comment: string };

export type MdlModel = {
  equations: MdlEquation[];
  settings: SimulationSettings;
  timeUnit?: string;
};

const CONTROL_NAMES = new Set(["FINAL TIME", "INITIAL TIME", "SAVEPER", "TIME STEP"]);

function stripQuotes(name: string) {
  return name.trim().replace(/^"(.*)"$/, "$1");
}

/** Splits the equation section on `|`, ignoring the sketch section and Vensim's comment-only entries. */
export function parseMdl(text: string): MdlModel {
  const body = text.replace(/^\{UTF-8\}/, "").split(/\\\\\\---\/\/\/ Sketch/)[0];
  const raw: MdlEquation[] = [];
  for (const chunk of body.split("|")) {
    // `A FUNCTION OF( … ) ~~|` is Vensim's unfinished-equation placeholder; the real equation follows.
    const entry = chunk.replace(/^[\s*]+/, "").replace(/^\.Control[\s\S]*?~[\s\S]*$/, "");
    if (!entry.trim() || /A FUNCTION OF/.test(entry)) continue;
    const [definition, units = "", comment = ""] = entry.split("~");
    const match = definition.match(/^\s*("[^"]+"|[^=]+?)\s*=\s*([\s\S]*)$/);
    if (!match) continue;
    raw.push({ name: stripQuotes(match[1]), expression: match[2].replace(/\\\s*\n/g, " ").replace(/\s+/g, " ").trim(), units: units.trim().replace(/\s*\[.*\]$/, ""), comment: comment.trim() });
  }
  const controls = new Map(raw.filter((equation) => CONTROL_NAMES.has(equation.name)).map((equation) => [equation.name, equation]));
  const equations = raw.filter((equation) => !CONTROL_NAMES.has(equation.name));
  const control = (name: string) => {
    const equation = controls.get(name);
    if (!equation) throw new Error(`.mdl has no ${name}`);
    return equation.expression;
  };
  const timeStep = Number(control("TIME STEP"));
  const savePerText = control("SAVEPER");
  const savePer = /TIME STEP/i.test(savePerText) ? timeStep : Number(savePerText);
  const timeUnit = controls.get("TIME STEP")?.units.toLowerCase();
  return {
    equations,
    settings: { initialTime: Number(control("INITIAL TIME")), finalTime: Number(control("FINAL TIME")), timeStep, savePer, ...(timeUnit ? { timeUnit } : {}) },
    ...(timeUnit ? { timeUnit } : {}),
  };
}

/**
 * Rewrites a Vensim right-hand side into the Studio's expression syntax:
 * multi-word and quoted names become identifiers, and `WITH LOOKUP` drops the
 * `[(x0,y0)-(x1,y1)]` axis metadata the Studio parser does not accept.
 */
export function translateExpression(expression: string, names: string[]): string {
  let text = expression.replace(/\[\([^\]]*\)\]\s*,/g, "");
  // Longest names first so "birth rate" is not split by "birth".
  const sorted = [...names].sort((a, b) => b.length - a.length);
  for (const name of sorted) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
    text = text.replace(new RegExp(`"${escaped}"|(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, "gi"), normalizeIdentifier(name));
  }
  return text;
}

type IntegParts = { net: string; initial: string };

function splitInteg(expression: string): IntegParts | null {
  const match = expression.match(/^INTEG\s*\(([\s\S]*)\)\s*$/i);
  if (!match) return null;
  // The net rate and initial value are separated by the top-level comma.
  let depth = 0;
  const inner = match[1];
  for (let index = 0; index < inner.length; index += 1) {
    const char = inner[index];
    if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (char === "," && depth === 0) return { net: inner.slice(0, index).trim(), initial: inner.slice(index + 1).trim() };
  }
  throw new Error(`INTEG without an initial value: ${expression}`);
}

export type MdlGraph = { nodes: GraphNode[]; edges: GraphEdge[]; settings: SimulationSettings };

/**
 * Builds the graph: every stock carries its INTEG net rate as its own
 * equation, every other equation is a variable. Initial values that are
 * expressions are evaluated once against the model's constants.
 */
export function mdlToGraph(model: MdlModel): MdlGraph {
  const names = model.equations.map((equation) => equation.name);
  const nodes: GraphNode[] = [];
  const constants = new Map<string, number>();
  for (const equation of model.equations) {
    const value = Number(translateExpression(equation.expression, names));
    if (Number.isFinite(value)) constants.set(normalizeIdentifier(equation.name), value);
  }
  const integs = model.equations.map((equation) => ({ equation, integ: splitInteg(equation.expression) }));
  // Stock initial values may reference other stocks' initial values, so resolve them in order of need.
  const initialValues = new Map<string, number>();
  const resolveInitial = (name: string, seen = new Set<string>()): number => {
    const key = normalizeIdentifier(name);
    const cached = initialValues.get(key);
    if (cached !== undefined) return cached;
    if (seen.has(key)) throw new Error(`Circular initial value for ${name}`);
    seen.add(key);
    const entry = integs.find((candidate) => normalizeIdentifier(candidate.equation.name) === key);
    if (!entry?.integ) throw new Error(`${name} is not a stock`);
    const tree = parseExpression(translateExpression(entry.integ.initial, names));
    const values = new Map(constants);
    for (const other of integs) if (other.integ && normalizeIdentifier(other.equation.name) !== key && new RegExp(`\\b${normalizeIdentifier(other.equation.name)}\\b`).test(translateExpression(entry.integ.initial, names))) values.set(normalizeIdentifier(other.equation.name), resolveInitial(other.equation.name, seen));
    const value = evaluateTree(tree, values);
    initialValues.set(key, value);
    return value;
  };
  for (const { equation, integ } of integs) {
    const id = normalizeIdentifier(equation.name);
    const units = equation.units || undefined;
    if (integ) {
      nodes.push({ id, label: equation.name, kind: "stock", x: 0, y: 0, detail: equation.comment, initialValue: resolveInitial(equation.name), equation: translateExpression(integ.net, names), ...(units ? { units } : {}) });
    } else {
      nodes.push({ id, label: equation.name, kind: "variable", x: 0, y: 0, detail: equation.comment, equation: translateExpression(equation.expression, names), ...(units ? { units } : {}) });
    }
  }
  return { nodes, edges: [], settings: model.settings };
}

export function loadMdl(text: string): MdlGraph {
  return mdlToGraph(parseMdl(text));
}
