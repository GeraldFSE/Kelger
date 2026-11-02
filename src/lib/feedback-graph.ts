import { flowStockIds, type GraphEdge, type GraphNode } from "@/lib/demo-model";

/** Drawn information paths plus each rate's effect on stocks; never simulation dependencies. */
export function feedbackAdjacency(nodes: GraphNode[], edges: GraphEdge[]) {
  const adjacency = new Map<string, string[]>(nodes.filter((node) => node.kind !== "loop").map((node) => [node.id, []]));
  for (const flow of edges.filter((edge) => edge.kind === "flow")) adjacency.set(flow.id, flowStockIds(flow, nodes));
  for (const edge of edges) {
    if (edge.kind !== "flow" && adjacency.has(edge.to)) adjacency.get(edge.from)?.push(edge.to);
  }
  return adjacency;
}
