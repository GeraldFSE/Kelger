import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { expressionReferences, parseExpression } from "@/lib/equation";
import { BUILTIN_IDENTIFIERS, normalizeIdentifier } from "@/lib/sim-model";
import { shadowOriginal } from "@/lib/shadow-variables";

/**
 * The "Causes" column of the equation editor: which model elements an
 * equation reads, and for a stock, which flows fill and drain it. Pure
 * lookups over the graph so the panels stay presentational.
 */

export type Cause = { id: string | null; label: string; role: "self" | "stock" | "inflow" | "outflow" | "input" | "reference" | "unknown" };

/** Missing connected inputs in the live draft; incomplete syntax is not evidence of a missing input. */
export function missingEquationInputs(expression: string, causes: Cause[]): Cause[] {
  let references: Set<string>;
  try { references = new Set(expression.trim() ? expressionReferences(parseExpression(expression)) : []); }
  catch { return []; }
  return causes.filter((cause) => cause.role === "input"
    && !references.has(normalizeIdentifier(cause.label))
    && !(cause.id && references.has(normalizeIdentifier(cause.id))));
}

function aliases(nodes: GraphNode[], edges: GraphEdge[]) {
  const map = new Map<string, { id: string; label: string }>();
  for (const node of nodes) {
    // A shadow is not a name an equation can read; its original is.
    if (node.kind === "shadow") continue;
    const entry = { id: node.id, label: node.label.trim() || node.id };
    map.set(normalizeIdentifier(node.id), entry);
    map.set(normalizeIdentifier(node.label), entry);
  }
  for (const edge of edges) {
    if (edge.kind !== "flow") continue;
    const entry = { id: edge.id, label: edge.label?.trim() || "Flow" };
    map.set(normalizeIdentifier(edge.id), entry);
    if (edge.label) map.set(normalizeIdentifier(edge.label), entry);
  }
  return map;
}

/** The node, flow or built-in supplying information; an orphaned shadow has none. */
function arrowSource(edge: GraphEdge, nodes: GraphNode[], edges: GraphEdge[]) {
  const source = nodes.find((candidate) => candidate.id === edge.from) ?? edges.find((candidate) => candidate.id === edge.from && candidate.kind === "flow");
  if (source?.kind !== "shadow") return source;
  return shadowOriginal(source, nodes);
}

/** Elements an expression references, in order of first use; an unparseable expression yields no causes. */
export function equationCauses(expression: string | undefined, nodes: GraphNode[], edges: GraphEdge[]): Cause[] {
  if (!expression?.trim()) return [];
  let names: string[];
  try { names = expressionReferences(parseExpression(expression)); }
  catch { return []; }
  const lookup = aliases(nodes, edges);
  const seen = new Set<string>();
  const causes: Cause[] = [];
  for (const name of names) {
    if (BUILTIN_IDENTIFIERS.has(name)) continue;
    const match = lookup.get(name);
    const key = match?.id ?? name;
    if (seen.has(key)) continue;
    seen.add(key);
    causes.push(match ? { id: match.id, label: match.label, role: "reference" } : { id: null, label: name, role: "unknown" });
  }
  return causes;
}

/** Inflows and outflows of a stock from the diagram (flow edges and legacy flow nodes). */
export function stockFlows(stock: GraphNode, nodes: GraphNode[], edges: GraphEdge[]): { inflows: Cause[]; outflows: Cause[] } {
  const inflows: Cause[] = [];
  const outflows: Cause[] = [];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  for (const edge of edges) {
    if (edge.kind === "flow") {
      const label = edge.label?.trim() || "Flow";
      if (edge.to === stock.id) inflows.push({ id: edge.id, label, role: "inflow" });
      if (edge.from === stock.id) outflows.push({ id: edge.id, label, role: "outflow" });
      continue;
    }
    const source = nodeById.get(edge.from);
    const target = nodeById.get(edge.to);
    if (source?.kind === "flow" && edge.to === stock.id) inflows.push({ id: source.id, label: source.label.trim() || "Flow", role: "inflow" });
    if (target?.kind === "flow" && edge.from === stock.id) outflows.push({ id: target.id, label: target.label.trim() || "Flow", role: "outflow" });
  }
  return { inflows, outflows };
}

/** The net-rate expression the diagram implies, using underscore identifiers: `Deliveries - Sales`. */
export function structuralNetFlow(stock: GraphNode, nodes: GraphNode[], edges: GraphEdge[]): string {
  const { inflows, outflows } = stockFlows(stock, nodes, edges);
  const term = (cause: Cause) => normalizeIdentifier(cause.label) || normalizeIdentifier(cause.id ?? "");
  const inflowText = inflows.map(term).join(" + ");
  const outflowText = outflows.map(term).join(" - ");
  if (!inflowText && !outflowText) return "";
  return outflowText ? `${inflowText || "0"} - ${outflowText}` : inflowText;
}

/** Causes shown for a variable: the nodes and flows whose causal arrows point into it, then anything else its equation reads. */
export function variableCauses(node: GraphNode, nodes: GraphNode[], edges: GraphEdge[]): Cause[] {
  const seen = new Set<string>([node.id]);
  const inputs: Cause[] = [];
  for (const edge of edges) {
    if (edge.kind === "flow" || edge.to !== node.id || seen.has(edge.from)) continue;
    const source = arrowSource(edge, nodes, edges);
    if (!source || source.kind === "cloud" || source.kind === "loop" || seen.has(source.id)) continue;
    seen.add(source.id);
    inputs.push({ id: source.id, label: source.label?.trim() || source.id, role: "input" });
  }
  const extra = equationCauses(node.equation ?? node.value, nodes, edges).filter((cause) => {
    const key = cause.id ?? cause.label;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...inputs, ...extra];
}

/** Causes shown for a flow: stocks, variables and other flows pointing into it, then anything else its rate equation reads. */
export function flowCauses(flow: GraphEdge, nodes: GraphNode[], edges: GraphEdge[]): Cause[] {
  const seen = new Set<string>([flow.id]);
  const inputs: Cause[] = [];
  for (const edge of edges) {
    if (edge.kind === "flow" || edge.to !== flow.id || seen.has(edge.from)) continue;
    const source = arrowSource(edge, nodes, edges);
    if (!source || source.kind === "cloud" || source.kind === "loop" || seen.has(source.id)) continue;
    seen.add(source.id);
    inputs.push({ id: source.id, label: source.label?.trim() || source.id, role: "input" });
  }
  const extra = equationCauses(flow.equation, nodes, edges).filter((cause) => {
    const key = cause.id ?? cause.label;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...inputs, ...extra];
}

/** Causes shown for a stock: the stock itself, its diagram flows, then anything else its INTEG equation reads. */
export function stockCauses(stock: GraphNode, nodes: GraphNode[], edges: GraphEdge[]): Cause[] {
  const { inflows, outflows } = stockFlows(stock, nodes, edges);
  const seen = new Set<string>([stock.id, ...inflows.map((cause) => cause.id!), ...outflows.map((cause) => cause.id!)]);
  const extra = equationCauses(stock.equation, nodes, edges).filter((cause) => {
    const key = cause.id ?? cause.label;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [{ id: stock.id, label: stock.label.trim() || stock.id, role: "stock" }, ...inflows, ...outflows, ...extra];
}
