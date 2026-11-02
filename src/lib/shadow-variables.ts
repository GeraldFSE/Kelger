import type { GraphEdge, GraphNode } from "@/lib/demo-model";

/**
 * Shadow (hidden) variables, Vensim's `<Time>`: a grey copy of an existing
 * stock or variable placed elsewhere on the diagram so its arrows do not have
 * to cross the sketch. A shadow has no equation, no causes and no name of its
 * own. Analyses run on the resolved graph, where every arrow leaving a
 * shadow leaves the original instead, so loops, causes and checks behave as
 * if the arrow were drawn from the original.
 */

/** `shadowOf` value for the builtin Time, which has no node of its own. */
export const SHADOW_TIME_ID = "__time__";

/** Vensim lists Time and the control variables with the model's own variables; equations read them without an arrow. */
export const BUILTIN_SHADOW_TARGETS = [
  { id: SHADOW_TIME_ID, label: "Time" },
  { id: "__final_time__", label: "FINAL TIME" },
  { id: "__initial_time__", label: "INITIAL TIME" },
  { id: "__saveper__", label: "SAVEPER" },
  { id: "__time_step__", label: "TIME STEP" },
] as const;

export type ShadowTarget = { id: string; label: string; kind: "stock" | "variable" | "builtin" };

const builtinTarget = (id: string | undefined): ShadowTarget | null => {
  const builtin = BUILTIN_SHADOW_TARGETS.find((entry) => entry.id === id);
  return builtin ? { id: builtin.id, label: builtin.label, kind: "builtin" } : null;
};

export type ShadowIssue = {
  code: "shadow_missing_original" | "shadow_has_input" | "shadow_unused";
  severity: "error" | "warning";
  message: string;
  nodeIds: string[];
  linkIds: string[];
};

export const isShadow = (node: GraphNode | undefined): node is GraphNode => node?.kind === "shadow";

/** Elements a shadow may show, alphabetically and case-insensitively. Shadows remain stock/variable aliases; rates connect directly from their valves. */
export function shadowTargets(nodes: GraphNode[]): ShadowTarget[] {
  const targets: ShadowTarget[] = nodes
    .filter((node) => (node.kind === "stock" || node.kind === "variable") && node.label.trim())
    .map((node) => ({ id: node.id, label: node.label.trim(), kind: node.kind as "stock" | "variable" }));
  for (const builtin of BUILTIN_SHADOW_TARGETS) targets.push({ id: builtin.id, label: builtin.label, kind: "builtin" });
  return targets.sort((left, right) => left.label.localeCompare(right.label, undefined, { sensitivity: "base" }));
}

/** The element a shadow shows, or null when it is gone (or the node is not a shadow). */
export function shadowOriginal(node: GraphNode, nodes: GraphNode[]): ShadowTarget | null {
  if (!isShadow(node) || !node.shadowOf) return null;
  const builtin = builtinTarget(node.shadowOf);
  if (builtin) return builtin;
  const original = nodes.find((candidate) => candidate.id === node.shadowOf);
  if (!original || (original.kind !== "stock" && original.kind !== "variable")) return null;
  return { id: original.id, label: original.label.trim() || node.label, kind: original.kind };
}

/** `<Name>` with the original's current name, so renaming the original renames every shadow. */
export function shadowDisplayLabel(node: GraphNode, nodes: GraphNode[]): string {
  return `<${shadowOriginal(node, nodes)?.label ?? node.label}>`;
}

export function createShadowNode(target: ShadowTarget, position: { x: number; y: number }, id: string): GraphNode {
  return { id, label: target.label, kind: "shadow", x: position.x, y: position.y, detail: "", shadowOf: target.id };
}

/** Shadows to delete with the given nodes, so no shadow is left pointing at nothing. */
export function dependentShadowIds(nodes: GraphNode[], deletedIds: Iterable<string>): string[] {
  const deleted = new Set(deletedIds);
  return nodes.filter((node) => isShadow(node) && node.shadowOf && deleted.has(node.shadowOf) && !deleted.has(node.id)).map((node) => node.id);
}

/**
 * The graph analyses see: shadows removed, arrows from a shadow redrawn from
 * its original. Arrows from a Time shadow are dropped (equations read Time
 * without an arrow), as are arrows into a shadow or from a shadow whose
 * original is gone; `shadowIssues` reports those. An arrow that duplicates
 * one already drawn from the original is dropped too.
 */
export function resolveShadows(nodes: GraphNode[], edges: GraphEdge[]): { nodes: GraphNode[]; edges: GraphEdge[] } {
  if (!nodes.some(isShadow)) return { nodes, edges };
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const seen = new Set(edges.filter((edge) => !isShadow(byId.get(edge.from)) && !isShadow(byId.get(edge.to))).map((edge) => `${edge.from}\u0000${edge.to}`));
  const resolved: GraphEdge[] = [];
  for (const edge of edges) {
    const source = byId.get(edge.from);
    if (isShadow(byId.get(edge.to))) continue;
    if (!isShadow(source)) { resolved.push(edge); continue; }
    const original = shadowOriginal(source, nodes);
    if (!original || original.kind === "builtin" || original.id === edge.to) continue;
    const key = `${original.id}\u0000${edge.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    resolved.push({ ...edge, from: original.id });
  }
  return { nodes: nodes.filter((node) => !isShadow(node)), edges: resolved };
}

/** What an arrow's tail stands for: a shadow's original (or builtin), otherwise the node itself. */
function arrowSourceKey(nodeId: string, nodes: GraphNode[]): string {
  const node = nodes.find((candidate) => candidate.id === nodeId);
  return isShadow(node) && node.shadowOf ? node.shadowOf : nodeId;
}

/**
 * Arrows already carrying the connection a new `from → to` arrow would make,
 * counting shadows as their originals. Vensim asks before drawing such an
 * arrow ("This connection already exists. Do you want to remove the old
 * arrow?"); an arrow with exactly the same ends is not included.
 */
export function equivalentArrows(nodes: GraphNode[], edges: GraphEdge[], from: string, to: string): GraphEdge[] {
  const key = arrowSourceKey(from, nodes);
  return edges.filter((edge) => edge.kind !== "flow" && edge.to === to && edge.from !== from && arrowSourceKey(edge.from, nodes) === key);
}

/** Problems that disappear in the resolved graph, so they are reported from the drawn one. */
export function shadowIssues(nodes: GraphNode[], edges: GraphEdge[]): ShadowIssue[] {
  const issues: ShadowIssue[] = [];
  for (const shadow of nodes.filter(isShadow)) {
    const label = shadowDisplayLabel(shadow, nodes);
    const outgoing = edges.filter((edge) => edge.from === shadow.id);
    const incoming = edges.filter((edge) => edge.to === shadow.id);
    if (!shadowOriginal(shadow, nodes)) {
      issues.push({ code: "shadow_missing_original", severity: "error", message: `${label} shows a variable that is no longer in the model. Delete it or add a new shadow.`, nodeIds: [shadow.id], linkIds: outgoing.map((edge) => edge.id) });
    }
    if (incoming.length) {
      issues.push({ code: "shadow_has_input", severity: "error", message: `${label} is a shadow, so nothing can point into it. Draw the arrow into the original variable instead.`, nodeIds: [shadow.id], linkIds: incoming.map((edge) => edge.id) });
    }
    if (!outgoing.length && !incoming.length) {
      issues.push({ code: "shadow_unused", severity: "warning", message: `${label} is not connected to anything yet. Draw an arrow from it to the variable it affects.`, nodeIds: [shadow.id], linkIds: [] });
    }
  }
  return issues;
}
