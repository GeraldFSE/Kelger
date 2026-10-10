import { canCreateFlowConnection, flowStockIds, isArrowIntoFlow, isPhysicalFlowConnection, type GraphEdge, type GraphNode } from "@/lib/demo-model";
import { checkExpression, normalizeIdentifier, type SimulationIssue } from "@/lib/simulation";
import { checkModelDimensions } from "@/lib/dimensions";
import { missingArrowIssues } from "@/lib/equation-arrows";
import { resolveShadows, shadowIssues } from "@/lib/shadow-variables";

/**
 * Structured, ID-bearing diagnostics for a model. These feed three surfaces:
 * the Issues panel (click to select and highlight), the intervention policy
 * (target selection for guidance), and the study trace. Every diagnostic names
 * the elements it is about so guidance can be grounded and highlighted.
 */

/** `info` is a tip (nothing is wrong); it sorts last and never blocks anything. */
export type DiagnosticSeverity = "error" | "warning" | "info";

export type DiagramMode = "cld" | "sfd";

/** A model with no stocks and no flows is still a causal loop diagram. */
export function inferDiagramMode(nodes: GraphNode[], edges: GraphEdge[]): DiagramMode {
  const hasStock = nodes.some((node) => node.kind === "stock" || node.kind === "flow" || node.kind === "cloud");
  const hasFlowEdge = edges.some((edge) => edge.kind === "flow");
  return hasStock || hasFlowEdge ? "sfd" : "cld";
}

export type DiagnosticCode =
  | "stock_missing_initial"
  | "equation_missing"
  | "equation_invalid"
  | "equation_unknown_reference"
  | "flow_missing_name"
  | "flow_missing_equation"
  | "flow_invalid_endpoints"
  | "edge_missing_node"
  | "node_disconnected"
  | "stock_no_flows"
  | "flow_node_disconnected"
  | "causal_missing_polarity"
  | "algebraic_cycle"
  | "delay_unused"
  | "loop_without_cycle"
  | "simulation_error"
  | "units_invalid"
  | "shadow_missing_original"
  | "shadow_has_input"
  | "shadow_unused"
  | "equation_missing_arrow"
  | `task:${string}`;

export type Diagnostic = {
  code: DiagnosticCode;
  severity: DiagnosticSeverity;
  message: string;
  nodeIds: string[];
  linkIds: string[];
};

export const MAX_DIAGNOSTICS = 24;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function idList(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 8) : [];
}

/** Accepts untrusted client input and returns only well-formed diagnostics. */
export function normalizeDiagnostics(value: unknown): Diagnostic[] {
  if (!Array.isArray(value)) return [];
  const diagnostics: Diagnostic[] = [];
  for (const item of value.slice(0, MAX_DIAGNOSTICS)) {
    if (!isRecord(item) || typeof item.code !== "string" || !item.code.trim() || typeof item.message !== "string" || !item.message.trim()) continue;
    if (item.severity !== "error" && item.severity !== "warning" && item.severity !== "info") continue;
    diagnostics.push({
      code: item.code.slice(0, 60) as DiagnosticCode,
      severity: item.severity,
      message: item.message.trim().slice(0, 300),
      nodeIds: idList(item.nodeIds),
      linkIds: idList(item.linkIds),
    });
  }
  return diagnostics;
}

function labelOf(node: GraphNode | undefined, fallback: string) {
  return node?.label.trim() || fallback;
}

function hasNumericValue(value: string | number | undefined) {
  if (typeof value === "number") return Number.isFinite(value);
  if (!value?.trim()) return false;
  return Number.isFinite(Number(value.replace(/,/g, "").trim()));
}

/** Directed cycle detection over an adjacency map; returns one cycle's node IDs or null. */
function findCycle(ids: Iterable<string>, adjacency: Map<string, string[]>): string[] | null {
  const state = new Map<string, "visiting" | "done">();
  const stack: string[] = [];
  function visit(id: string): string[] | null {
    const current = state.get(id);
    if (current === "done") return null;
    if (current === "visiting") return stack.slice(stack.indexOf(id));
    state.set(id, "visiting");
    stack.push(id);
    for (const next of adjacency.get(id) ?? []) {
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(id, "done");
    return null;
  }
  for (const id of ids) {
    const cycle = visit(id);
    if (cycle) return cycle;
  }
  return null;
}

export function severityRank(severity: DiagnosticSeverity) {
  return severity === "error" ? 0 : severity === "warning" ? 1 : 2;
}

/** Findings that only say "this is unattached" or "this is unused" are the vaguest starting points for guidance. */
const VAGUE_CODES = new Set<DiagnosticCode>(["node_disconnected", "delay_unused", "loop_without_cycle", "flow_node_disconnected", "shadow_unused"]);

/**
 * Within one severity, task-key findings come first (they describe the piece
 * of the assignment that is missing), then specific structural or equation
 * problems, then the vague "not connected / not used" notes. The first entry
 * is the one the guide is told to focus on, so this order shapes guidance.
 */
export function codeRank(code: DiagnosticCode) {
  if (code.startsWith("task:")) return 0;
  if (VAGUE_CODES.has(code)) return 2;
  return 1;
}

/**
 * The Issues panel's order: every unit issue first (unit errors, then unit notes), then everything else in its
 * existing order. Only the panel uses this; the guide keeps `sortDiagnostics`.
 */
export function issuesPanelOrder(diagnostics: Diagnostic[]) {
  const rank = (diagnostic: Diagnostic) => diagnostic.code !== "units_invalid" ? 2 : diagnostic.severity === "error" ? 0 : 1;
  return diagnostics.map((diagnostic, index) => ({ diagnostic, index })).sort((left, right) => rank(left.diagnostic) - rank(right.diagnostic) || left.index - right.index).map(({ diagnostic }) => diagnostic);
}

export function sortDiagnostics(diagnostics: Diagnostic[]) {
  return [...diagnostics].sort((left, right) => severityRank(left.severity) - severityRank(right.severity) || codeRank(left.code) - codeRank(right.code));
}

/**
 * Generic structural and equation checks. Rules that only make sense for a
 * runnable stock-and-flow model are gated on the presence of a stock so a
 * pure causal loop diagram is not flooded with simulation warnings.
 */
export function diagnoseModel(drawnNodes: GraphNode[], drawnEdges: GraphEdge[]): Diagnostic[] {
  // Shadow problems are judged on the drawing; every other rule sees arrows from a shadow as arrows from its original.
  const diagnostics: Diagnostic[] = [...shadowIssues(drawnNodes, drawnEdges), ...missingArrowIssues(drawnNodes, drawnEdges)];
  const { nodes, edges } = resolveShadows(drawnNodes, drawnEdges);
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const stocks = nodes.filter((node) => node.kind === "stock");
  const isSfd = stocks.length > 0;
  const flowEdges = edges.filter((edge) => edge.kind === "flow");
  const flowEdgeById = new Map(edges.filter((edge) => edge.kind === "flow").map((edge) => [edge.id, edge]));
  const validEdges = edges.filter((edge) => nodeMap.has(edge.from) && (nodeMap.has(edge.to) || isArrowIntoFlow(edge, edges)));
  /** Where an arrow's influence lands for loop detection: a node, or the stock(s) a targeted flow changes. */
  const arrowTargets = (edge: GraphEdge) => nodeMap.has(edge.to) ? [edge.to] : flowStockIds(flowEdgeById.get(edge.to)!, nodes);

  for (const edge of edges) {
    if (!nodeMap.has(edge.from) || !(nodeMap.has(edge.to) || isArrowIntoFlow(edge, edges))) {
      diagnostics.push({ code: "edge_missing_node", severity: "error", message: "An arrow points to a node that no longer exists.", nodeIds: [], linkIds: [edge.id] });
    }
  }

  // Names every equation may reference: node ids/labels plus flow-edge labels/ids.
  const knownNames = new Set<string>();
  for (const node of nodes) {
    knownNames.add(node.id);
    knownNames.add(node.label);
  }
  for (const edge of flowEdges) {
    knownNames.add(edge.id);
    if (edge.label?.trim()) knownNames.add(edge.label);
  }

  const referencedNames = new Set<string>();
  const checkEquation = (expression: string, owner: { label: string; nodeIds: string[]; linkIds: string[] }) => {
    const check = checkExpression(expression, knownNames);
    for (const reference of check.references) referencedNames.add(reference);
    if (check.ok) return;
    if (check.unknownReferences.length) {
      diagnostics.push({ code: "equation_unknown_reference", severity: "error", message: `${owner.label} refers to “${check.unknownReferences[0]}”, which is not an element in this model.`, ...owner });
      return;
    }
    diagnostics.push({ code: "equation_invalid", severity: "error", message: `${owner.label} has an equation that cannot be read: ${check.error}.`, ...owner });
  };

  for (const stock of stocks) {
    if (!hasNumericValue(stock.initialValue) && !hasNumericValue(stock.value)) {
      diagnostics.push({ code: "stock_missing_initial", severity: "error", message: `${labelOf(stock, "This stock")} needs an initial level before it can accumulate.`, nodeIds: [stock.id], linkIds: [] });
    }
  }

  for (const stock of stocks) {
    const expression = stock.equation?.trim();
    if (expression) checkEquation(expression, { label: `${labelOf(stock, "This stock")} (INTEG)`, nodeIds: [stock.id], linkIds: [] });
  }

  for (const node of nodes) {
    if (node.kind !== "variable" && node.kind !== "flow") continue;
    const expression = node.equation?.trim() || node.value?.trim() || "";
    if (!expression) {
      if (node.kind === "flow") {
        diagnostics.push({ code: "equation_missing", severity: "error", message: `${labelOf(node, "This flow")} needs a rate equation.`, nodeIds: [node.id], linkIds: [] });
      } else if (isSfd) {
        diagnostics.push({ code: "equation_missing", severity: "warning", message: `${labelOf(node, "This variable")} has no value or equation, so the simulation cannot use it.`, nodeIds: [node.id], linkIds: [] });
      }
      continue;
    }
    if (hasNumericValue(expression)) continue;
    checkEquation(expression, { label: labelOf(node, "This element"), nodeIds: [node.id], linkIds: [] });
  }

  for (const edge of flowEdges) {
    const source = nodeMap.get(edge.from);
    const target = nodeMap.get(edge.to);
    const label = edge.label?.trim() || "This flow";
    if (source && target && !canCreateFlowConnection(source, target)) {
      diagnostics.push({ code: "flow_invalid_endpoints", severity: "error", message: `${label} must connect a stock to another stock or a cloud.`, nodeIds: [edge.from, edge.to], linkIds: [edge.id] });
    }
    if (!edge.label?.trim()) {
      diagnostics.push({ code: "flow_missing_name", severity: "error", message: "A flow connection needs a name.", nodeIds: [], linkIds: [edge.id] });
    }
    const expression = edge.equation?.trim() || "";
    if (!expression) {
      diagnostics.push({ code: "flow_missing_equation", severity: "error", message: `${label} needs a rate equation.`, nodeIds: [], linkIds: [edge.id] });
    } else if (!hasNumericValue(expression)) {
      checkEquation(expression, { label, nodeIds: [], linkIds: [edge.id] });
    }
  }

  if (nodes.length > 1) {
    const connected = new Set(validEdges.flatMap((edge) => [edge.from, edge.to]));
    for (const node of nodes) {
      if (node.kind === "loop" || connected.has(node.id)) continue;
      diagnostics.push({ code: "node_disconnected", severity: "warning", message: `${labelOf(node, "This element")} is not connected to anything yet.`, nodeIds: [node.id], linkIds: [] });
    }
  }

  const legacyFlowNodes = nodes.filter((node) => node.kind === "flow");
  const stocksWithFlows = new Set<string>();
  const connectedFlowNodes = new Set<string>();
  for (const edge of validEdges) {
    const source = nodeMap.get(edge.from);
    const target = nodeMap.get(edge.to);
    if (edge.kind === "flow") {
      if (source?.kind === "stock") stocksWithFlows.add(source.id);
      if (target?.kind === "stock") stocksWithFlows.add(target.id);
    }
    if (isPhysicalFlowConnection(source, target)) {
      if (source?.kind === "stock") stocksWithFlows.add(source.id);
      if (target?.kind === "stock") stocksWithFlows.add(target.id);
      if (source?.kind === "flow") connectedFlowNodes.add(source.id);
      if (target?.kind === "flow") connectedFlowNodes.add(target.id);
    }
  }
  for (const stock of stocks) {
    if (stocksWithFlows.has(stock.id) || stock.equation?.trim()) continue;
    diagnostics.push({ code: "stock_no_flows", severity: "warning", message: `${labelOf(stock, "This stock")} has no inflow or outflow, so its level will stay flat.`, nodeIds: [stock.id], linkIds: [] });
  }
  for (const flow of legacyFlowNodes) {
    if (connectedFlowNodes.has(flow.id)) continue;
    diagnostics.push({ code: "flow_node_disconnected", severity: "warning", message: `${labelOf(flow, "This flow")} is not connected to a stock, so it does not change any level.`, nodeIds: [flow.id], linkIds: [] });
  }

  for (const edge of validEdges) {
    if (edge.kind === "flow" || edge.polarity) continue;
    const source = nodeMap.get(edge.from);
    const target = nodeMap.get(edge.to);
    if (isPhysicalFlowConnection(source, target)) continue;
    diagnostics.push({ code: "causal_missing_polarity", severity: "warning", message: `The arrow from ${labelOf(source, "the source")} to ${labelOf(target, "the target")} has no polarity yet.`, nodeIds: [edge.from, edge.to], linkIds: [edge.id] });
  }

  if (isSfd) {
    // Same-step algebraic dependencies between equations must not form a loop;
    // loops are only legal when they pass through a stock (which integrates over time).
    const equationIds = new Set(nodes.filter((node) => node.kind === "variable" || node.kind === "flow").map((node) => node.id));
    const adjacency = new Map<string, string[]>([...equationIds].map((id) => [id, []]));
    for (const edge of validEdges) {
      if (equationIds.has(edge.from) && equationIds.has(edge.to) && edge.from !== edge.to) adjacency.get(edge.to)?.push(edge.from);
    }
    const cycle = findCycle(equationIds, adjacency);
    if (cycle) {
      const cycleSet = new Set(cycle);
      const cycleEdges = validEdges.filter((edge) => cycleSet.has(edge.from) && cycleSet.has(edge.to)).map((edge) => edge.id);
      diagnostics.push({ code: "algebraic_cycle", severity: "error", message: `${cycle.map((id) => labelOf(nodeMap.get(id), id)).join(" → ")} form a loop with no stock in it, so their equations depend on each other in the same time step.`, nodeIds: cycle.slice(0, 8), linkIds: cycleEdges.slice(0, 8) });
    }

    for (const node of nodes) {
      if (node.kind !== "variable" || !/\bdelay\b/i.test(node.label)) continue;
      if (referencedNames.has(normalizeIdentifier(node.id)) || referencedNames.has(normalizeIdentifier(node.label))) continue;
      diagnostics.push({ code: "delay_unused", severity: "warning", message: `${labelOf(node, "The delay")} is not used by any equation, so changing it will not affect the simulation.`, nodeIds: [node.id], linkIds: [] });
    }
  }

  const loopMarkers = nodes.filter((node) => node.kind === "loop");
  if (loopMarkers.length) {
    const graphIds = nodes.filter((node) => node.kind !== "loop").map((node) => node.id);
    const adjacency = new Map<string, string[]>(graphIds.map((id) => [id, []]));
    for (const edge of validEdges) for (const target of arrowTargets(edge)) adjacency.get(edge.from)?.push(target);
    if (!findCycle(graphIds, adjacency)) {
      diagnostics.push({ code: "loop_without_cycle", severity: "warning", message: `${labelOf(loopMarkers[0], "The loop marker")} is present, but no arrows currently close a feedback loop.`, nodeIds: loopMarkers.map((node) => node.id).slice(0, 8), linkIds: [] });
    }
  }

  // Unit mismatches are listed as notes, as Vensim's Units Check lists them; only unreadable units are errors. Missing units stay quiet.
  if (isSfd) diagnostics.push(...checkModelDimensions(nodes, edges).filter((issue) => issue.severity === "error" || issue.kind === "mismatch" || issue.kind === "lookup").map(({ kind: _kind, ...issue }) => ({ ...issue, code: "units_invalid" as const })));
  return sortDiagnostics(diagnostics).slice(0, MAX_DIAGNOSTICS);
}

/** Converts structured simulation issues into diagnostics; the element IDs come from the engine, not from label matching. */
export function simulationIssueDiagnostics(issues: SimulationIssue[]): Diagnostic[] {
  return issues.filter((issue) => issue.severity === "error").slice(0, 8).map((issue) => ({
    code: "simulation_error",
    severity: "error",
    message: issue.message,
    nodeIds: [...new Set(issue.nodeIds)].slice(0, 8),
    linkIds: [...new Set(issue.linkIds)].slice(0, 8),
  }));
}

/** Converts simulation-run error strings into diagnostics so they share one channel (legacy string path). */
export function simulationErrorDiagnostics(errors: string[], nodes: GraphNode[] = [], edges: GraphEdge[] = []): Diagnostic[] {
  const elements = [
    ...nodes.map((node) => ({ id: node.id, label: node.label.trim(), kind: "node" as const })),
    ...edges.map((edge) => ({ id: edge.id, label: edge.label?.trim() ?? "", kind: "edge" as const })),
  ].filter((element) => element.label.length > 0).sort((left, right) => right.label.length - left.label.length);

  return errors.slice(0, 8).map((message) => {
    const normalizedMessage = message.toLowerCase();
    const match = elements.find((element) => normalizedMessage.startsWith(`${element.label.toLowerCase()}:`) || normalizedMessage.includes(`“${element.label.toLowerCase()}”`));
    return {
      code: "simulation_error",
      severity: "error",
      message,
      nodeIds: match?.kind === "node" ? [match.id] : [],
      linkIds: match?.kind === "edge" ? [match.id] : [],
    };
  });
}
