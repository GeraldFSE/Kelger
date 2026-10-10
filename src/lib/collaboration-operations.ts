import type { GraphEdge, GraphNode } from "@/lib/demo-model";

/** Accept information links into a flow, but require flow endpoints to be nodes. */
export function canApplyRemoteEdge(edge: GraphEdge, nodes: GraphNode[], edges: GraphEdge[]) {
  const sourceExists = nodes.some((node) => node.id === edge.from);
  const targetIsNode = nodes.some((node) => node.id === edge.to);
  const targetIsFlow = edge.kind !== "flow" && edges.some((candidate) => candidate.id === edge.to && candidate.kind === "flow");
  const duplicate = edges.some((candidate) => candidate.id === edge.id || (candidate.from === edge.from && candidate.to === edge.to));
  return sourceExists && (targetIsNode || targetIsFlow) && !duplicate;
}

export function applyRemoteNodeDeletion(nodes: GraphNode[], edges: GraphEdge[], nodeIds: string[]) {
  const deletedNodes = new Set(nodeIds);
  const removedEdges = new Set(edges
    .filter((edge) => deletedNodes.has(edge.from) || deletedNodes.has(edge.to))
    .map((edge) => edge.id));
  return {
    nodes: nodes.filter((node) => !deletedNodes.has(node.id)),
    edges: edges.filter((edge) => !deletedNodes.has(edge.from)
      && !deletedNodes.has(edge.to)
      && !removedEdges.has(edge.id)
      && !removedEdges.has(edge.to)),
  };
}

export function applyRemoteEdgeDeletion(edges: GraphEdge[], edgeIds: string[]) {
  const deletedEdges = new Set(edgeIds);
  return edges.filter((edge) => !deletedEdges.has(edge.id) && !deletedEdges.has(edge.to));
}
