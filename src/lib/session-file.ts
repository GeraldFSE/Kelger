import { MAX_ARROW_CURVE } from "@/lib/demo-model";
import { clampLoopSize, isLoopDirection } from "@/lib/loop-marker";
import type { GraphConnectionStyle, GraphEdge, GraphEdgeKind, GraphNode, GraphNodeKind } from "@/lib/demo-model";
import { parseModelSettings, type ModelSettings } from "@/lib/model-settings";

export const SESSION_FILE_FORMAT = "utc2704-session";
export const SESSION_FILE_VERSION = 1;

export type SessionFile = {
  format: typeof SESSION_FILE_FORMAT;
  version: typeof SESSION_FILE_VERSION;
  sessionId: string;
  title: string;
  exportedAt: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Time bounds (Model settings). Optional so files exported before they existed still import. */
  modelSettings?: ModelSettings;
};

type ParsedSessionFile = Pick<SessionFile, "title" | "nodes" | "edges" | "modelSettings">;

/** Import diagram content without renaming the destination project. */
export function modelImportContent(currentTitle: string, imported: ParsedSessionFile): Pick<SessionFile, "title" | "nodes" | "edges"> {
  return { title: currentTitle, nodes: imported.nodes, edges: imported.edges };
}

const NODE_KINDS = new Set<GraphNodeKind>(["variable", "stock", "flow", "cloud", "loop", "shadow"]);
const EDGE_KINDS = new Set<GraphEdgeKind>(["causal", "flow"]);
const CONNECTION_STYLES = new Set<GraphConnectionStyle>(["smoothstep", "bezier", "straight"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(message: string): { ok: false; error: string } {
  return { ok: false, error: `Import failed: ${message}` };
}

export function createSessionFile(sessionId: string, title: string, nodes: GraphNode[], edges: GraphEdge[], modelSettings?: ModelSettings): SessionFile {
  return {
    format: SESSION_FILE_FORMAT,
    version: SESSION_FILE_VERSION,
    sessionId,
    title,
    exportedAt: new Date().toISOString(),
    nodes,
    edges,
    ...(modelSettings ? { modelSettings } : {}),
  };
}

export function parseSessionFile(input: unknown): { ok: true; value: ParsedSessionFile } | { ok: false; error: string } {
  if (!isRecord(input)) return invalid("choose a JSON model file.");
  if (input.format !== undefined && input.format !== SESSION_FILE_FORMAT) return invalid("This is not a supported model file.");
  if (input.version !== undefined && input.version !== SESSION_FILE_VERSION) return invalid("this model file version is not supported.");
  if (!Array.isArray(input.nodes) || !Array.isArray(input.edges)) return invalid("the file must contain nodes and edges.");
  if (input.nodes.length > 500) return invalid("a model can contain at most 500 nodes.");
  if (input.edges.length > 1000) return invalid("a model can contain at most 1,000 arrows.");

  const nodeIds = new Set<string>();
  const nodes: GraphNode[] = [];
  for (const [index, rawNode] of input.nodes.entries()) {
    if (!isRecord(rawNode)) return invalid(`node ${index + 1} is not valid.`);
    const { id, label, kind, x, y, detail, units, value, initialValue, equation, shadowOf, loopDirection, loopSize } = rawNode;
    if (typeof id !== "string" || !id.trim()) return invalid(`node ${index + 1} needs an ID.`);
    if (nodeIds.has(id)) return invalid(`node ID "${id}" is repeated.`);
    if (typeof label !== "string" || !label.trim()) return invalid(`node "${id}" needs a name.`);
    if (typeof kind !== "string" || !NODE_KINDS.has(kind as GraphNodeKind)) return invalid(`node "${id}" has an unsupported type.`);
    if (typeof x !== "number" || !Number.isFinite(x) || typeof y !== "number" || !Number.isFinite(y)) return invalid(`node "${id}" needs a valid position.`);
    if (detail !== undefined && typeof detail !== "string") return invalid(`node "${id}" has invalid detail text.`);
    if (units !== undefined && typeof units !== "string") return invalid(`node "${id}" has invalid units.`);
    if (value !== undefined && typeof value !== "string" && typeof value !== "number") return invalid(`node "${id}" has an invalid value.`);
    if (initialValue !== undefined && (typeof initialValue !== "number" || !Number.isFinite(initialValue))) return invalid(`node "${id}" has an invalid initial value.`);
    if (equation !== undefined && typeof equation !== "string") return invalid(`node "${id}" has an invalid equation.`);
    if (kind === "shadow" && (typeof shadowOf !== "string" || !shadowOf.trim())) return invalid(`hidden variable "${id}" must name the variable it shows.`);
    if (loopDirection !== undefined && !isLoopDirection(loopDirection)) return invalid(`loop "${id}" must turn clockwise or counterclockwise.`);
    if (loopSize !== undefined && (typeof loopSize !== "number" || !Number.isFinite(loopSize))) return invalid(`loop "${id}" has an invalid size.`);

    nodeIds.add(id);
    nodes.push({
      id,
      label,
      kind: kind as GraphNodeKind,
      x,
      y,
      detail: typeof detail === "string" ? detail : "",
      ...(typeof units === "string" && units.trim() ? { units: units.trim().slice(0, 40) } : {}),
      ...(value !== undefined ? { value: String(value) } : {}),
      ...(initialValue !== undefined ? { initialValue } : {}),
      ...(equation !== undefined ? { equation } : {}),
      ...(kind === "shadow" ? { shadowOf: shadowOf as string } : {}),
      ...(kind === "loop" && isLoopDirection(loopDirection) ? { loopDirection } : {}),
      ...(kind === "loop" && typeof loopSize === "number" ? { loopSize: clampLoopSize(loopSize) } : {}),
    });
  }

  const edgeIds = new Set<string>();
  const edgePairs = new Set<string>();
  const edges: GraphEdge[] = [];
  for (const [index, rawEdge] of input.edges.entries()) {
    if (!isRecord(rawEdge)) return invalid(`arrow ${index + 1} is not valid.`);
    const { id, from, to, kind, polarity, label, units, equation, connectionStyle, curve } = rawEdge;
    if (typeof id !== "string" || !id.trim()) return invalid(`arrow ${index + 1} needs an ID.`);
    if (edgeIds.has(id)) return invalid(`arrow ID "${id}" is repeated.`);
    // Causal arrows may start/end on flows by ID; physical flows themselves must join nodes.
    const targetOk = typeof to === "string" && (nodeIds.has(to) || (kind !== "flow" && input.edges.some((candidate) => isRecord(candidate) && candidate.id === to && candidate.kind === "flow")));
    const sourceOk = typeof from === "string" && (nodeIds.has(from) || (kind !== "flow" && input.edges.some((candidate) => isRecord(candidate) && candidate.id === from && candidate.kind === "flow")));
    if (!sourceOk || !targetOk) return invalid(`arrow "${id}" points to a missing node.`);
    if (from === to) return invalid(`arrow "${id}" cannot point to itself.`);
    const pair = `${from}→${to}`;
    if (kind !== undefined && (typeof kind !== "string" || !EDGE_KINDS.has(kind as GraphEdgeKind))) return invalid(`arrow "${id}" has an unsupported type.`);
    if (edgePairs.has(pair)) return invalid(`the connection from "${from}" to "${to}" is repeated.`);
    if (polarity !== undefined && polarity !== "+" && polarity !== "-") return invalid(`arrow "${id}" has an invalid polarity.`);
    if (label !== undefined && typeof label !== "string") return invalid(`arrow "${id}" has invalid label text.`);
    if (units !== undefined && typeof units !== "string") return invalid(`arrow "${id}" has invalid units.`);
    if (equation !== undefined && typeof equation !== "string") return invalid(`arrow "${id}" has an invalid equation.`);
    if (curve !== undefined && (typeof curve !== "number" || !Number.isFinite(curve))) return invalid(`arrow "${id}" has an invalid curve.`);
    if (connectionStyle !== undefined || connectionStyle === null) {
      if (typeof connectionStyle !== "string" || !CONNECTION_STYLES.has(connectionStyle as GraphConnectionStyle)) return invalid(`arrow "${id}" has an unsupported connection style.`);
    }

    edgeIds.add(id);
    edgePairs.add(pair);
    edges.push({
      id,
      from,
      to,
      ...(kind !== undefined ? { kind: kind as GraphEdgeKind } : {}),
      ...(polarity !== undefined ? { polarity } : {}),
      ...(label !== undefined ? { label } : {}),
      ...(units !== undefined ? { units } : {}),
      ...(equation !== undefined ? { equation } : {}),
      ...(connectionStyle !== undefined ? { connectionStyle: connectionStyle as GraphConnectionStyle } : {}),
      ...(typeof curve === "number" ? { curve: Math.max(-MAX_ARROW_CURVE, Math.min(MAX_ARROW_CURVE, curve)) } : {}),
    });
  }

  const modelSettings = input.modelSettings === undefined ? null : parseModelSettings(input.modelSettings);
  if (input.modelSettings !== undefined && !modelSettings) return invalid("the model settings (time bounds) are not valid.");

  const title = typeof input.title === "string" && input.title.trim() ? input.title.trim() : "Untitled model";
  return { ok: true, value: { title, nodes, edges, ...(modelSettings ? { modelSettings } : {}) } };
}
