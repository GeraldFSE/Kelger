import type { ToolCall, ToolDefinition } from "@/lib/ai-provider";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";

/**
 * The one tool the guide may call: point at elements of the learner's model.
 * The tool never edits anything — the application validates the ids against
 * the submitted model and the canvas draws a halo around them. A `reason`
 * travels with the highlight so the panel can say why those elements matter.
 */

export const HIGHLIGHT_TOOL_NAME = "highlight_elements";

export const HIGHLIGHT_TOOL: ToolDefinition = {
  name: HIGHLIGHT_TOOL_NAME,
  description: "Deliver your reply to the learner: highlight the nodes and links your message is about so they glow on the canvas, and pass the message itself. Call it exactly once per reply, with ids copied exactly from the model JSON (empty lists if the message is about no particular element).",
  parameters: {
    type: "object",
    properties: {
      message: { type: "string", description: "Your reply to the learner: two or three plain sentences, no markdown, no JSON." },
      nodeIds: { type: "array", items: { type: "string" }, description: "Ids of nodes to highlight, copied exactly from the model JSON." },
      linkIds: { type: "array", items: { type: "string" }, description: "Ids of links to highlight, copied exactly from the model JSON." },
      reason: { type: "string", description: "One short clause, under 12 words, saying why these elements matter right now." },
    },
    required: ["message", "nodeIds", "linkIds", "reason"],
  },
};

export type HighlightRequest = { nodeIds: string[]; linkIds: string[]; reason: string; /** The reply text when the model delivered it through the tool. */ message: string | null };

function stringList(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim()).slice(0, 8) : [];
}

/** Merges every highlight_elements call in a reply into one request; unknown tools are ignored. */
export function extractHighlightRequest(toolCalls: ToolCall[]): HighlightRequest | null {
  const calls = toolCalls.filter((call) => call.name === HIGHLIGHT_TOOL_NAME);
  if (!calls.length) return null;
  const nodeIds = [...new Set(calls.flatMap((call) => stringList(call.args.nodeIds)))].slice(0, 8);
  const linkIds = [...new Set(calls.flatMap((call) => stringList(call.args.linkIds)))].slice(0, 8);
  const reason = calls.map((call) => (typeof call.args.reason === "string" ? call.args.reason.trim() : "")).filter(Boolean).join(" ").slice(0, 160);
  const message = calls.map((call) => (typeof call.args.message === "string" ? call.args.message.trim() : "")).filter(Boolean).join(" ") || null;
  return { nodeIds, linkIds, reason, message };
}

/** What the application tells the model after applying a highlight: which ids were real, so it can correct its message if needed. */
export function highlightToolResult(request: HighlightRequest, nodes: GraphNode[], edges: GraphEdge[]) {
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edgeIds = new Set(edges.map((edge) => edge.id));
  const applied = { nodeIds: request.nodeIds.filter((id) => nodeIds.has(id)), linkIds: request.linkIds.filter((id) => edgeIds.has(id)) };
  const unknown = [...request.nodeIds.filter((id) => !nodeIds.has(id)), ...request.linkIds.filter((id) => !edgeIds.has(id))];
  return { applied, ...(unknown.length ? { ignoredUnknownIds: unknown } : {}) };
}
