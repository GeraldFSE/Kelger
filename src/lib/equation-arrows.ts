import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { expressionReferences, parseExpression } from "@/lib/equation";
import { normalizeIdentifier } from "@/lib/sim-model";
import { SHADOW_TIME_ID } from "@/lib/shadow-variables";

/**
 * Vensim's rule that an equation may only read what an arrow brings in,
 * including Time, which is brought in as a hidden <Time> (Thu Flu's Policy 2).
 * A missing arrow is an error: the Studio will not run the model until it is
 * drawn. Flows can supply information too; for a flow's rate an arrow into its stock also counts, as older
 * Kelger models drew them before arrows could end on a flow.
 */

export type MissingArrowIssue = { code: "equation_missing_arrow"; severity: "error"; message: string; nodeIds: string[]; linkIds: string[] };

/** Built-in names and the hidden-variable target that stands for each. */
const BUILTIN_SOURCES: Record<string, { id: string; label: string }> = {
  time: { id: SHADOW_TIME_ID, label: "Time" },
  time_step: { id: "__time_step__", label: "TIME STEP" },
  dt: { id: "__time_step__", label: "TIME STEP" },
  initial_time: { id: "__initial_time__", label: "INITIAL TIME" },
  final_time: { id: "__final_time__", label: "FINAL TIME" },
  saveper: { id: "__saveper__", label: "SAVEPER" },
};

/** `alsoInto`: arrows into a flow's stocks also count, as older Kelger models drew them before arrows could end on a flow. */
type Owner = { id: string; label: string; expression: string; target: { nodeIds: string[]; linkIds: string[] }; alsoInto?: string[] };

export function missingArrowIssues(nodes: GraphNode[], edges: GraphEdge[]): MissingArrowIssue[] {
  const byName = new Map<string, { id: string; label: string }>();
  for (const node of nodes) {
    if (node.kind !== "stock" && node.kind !== "variable" && node.kind !== "flow") continue;
    byName.set(normalizeIdentifier(node.id), node);
    if (node.label.trim()) byName.set(normalizeIdentifier(node.label), node);
  }
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const flowById = new Map(edges.filter((edge) => edge.kind === "flow").map((edge) => [edge.id, edge]));
  for (const flow of flowById.values()) {
    const entry = { id: flow.id, label: flow.label?.trim() || flow.id };
    byName.set(normalizeIdentifier(flow.id), entry);
    if (flow.label?.trim()) byName.set(normalizeIdentifier(flow.label), entry);
  }
  // What each arrow brings in: a shadow stands for its original (or a built-in such as Time).
  const sourcesInto = new Map<string, Set<string>>();
  for (const edge of edges) {
    if (edge.kind === "flow") continue;
    const source = nodeById.get(edge.from) ?? flowById.get(edge.from);
    if (!source) continue;
    const key = source.kind === "shadow" ? source.shadowOf ?? "" : source.id;
    sourcesInto.set(edge.to, (sourcesInto.get(edge.to) ?? new Set()).add(key));
  }

  const owners: Owner[] = [];
  for (const node of nodes) {
    if (node.kind !== "variable" && node.kind !== "flow") continue;
    const expression = node.equation?.trim() || node.value?.trim() || "";
    if (expression) owners.push({ id: node.id, label: node.label.trim() || "This element", expression, target: { nodeIds: [node.id], linkIds: [] } });
  }
  for (const edge of edges) {
    if (edge.kind !== "flow" || !edge.equation?.trim()) continue;
    owners.push({ id: edge.id, label: edge.label?.trim() || "This flow", expression: edge.equation.trim(), target: { nodeIds: [], linkIds: [edge.id] }, alsoInto: [edge.from, edge.to].filter((id) => nodeById.get(id)?.kind === "stock") });
  }

  const issues: MissingArrowIssue[] = [];
  for (const owner of owners) {
    let names: string[];
    try { names = expressionReferences(parseExpression(owner.expression)); }
    catch { continue; }
    const arrived = new Set([owner.id, ...(owner.alsoInto ?? [])].flatMap((id) => [...(sourcesInto.get(id) ?? [])]));
    const reported = new Set<string>();
    for (const name of names) {
      const builtin = BUILTIN_SOURCES[name];
      const source = builtin ? null : byName.get(name);
      // Unknown names are reported by the equation check.
      if (!builtin && (!source || source.id === owner.id)) continue;
      const key = builtin ? builtin.id : source!.id;
      if (arrived.has(key) || reported.has(key)) continue;
      reported.add(key);
      issues.push(builtin
        ? { code: "equation_missing_arrow", severity: "error", message: `${owner.label} reads ${builtin.label}, but no arrow brings it in. Add a hidden variable <${builtin.label}> and draw an arrow from it, as in Vensim.`, ...owner.target }
        : { code: "equation_missing_arrow", severity: "error", message: `${owner.label} reads ${source!.label.trim()}, but there is no arrow from ${source!.label.trim()}${flowById.has(source!.id) ? "" : " (or a hidden copy of it)"}. Draw that arrow so the diagram shows the cause, as in Vensim.`, nodeIds: [...owner.target.nodeIds, ...(flowById.has(source!.id) ? [] : [source!.id])], linkIds: [...owner.target.linkIds, ...(flowById.has(source!.id) ? [source!.id] : [])] });
    }
  }
  return issues;
}
