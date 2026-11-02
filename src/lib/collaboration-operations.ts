import type { GraphEdge, GraphNode } from "@/lib/demo-model";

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
      && !removedEdges.has(edge.from)
      && !removedEdges.has(edge.to)),
  };
}

export function applyRemoteEdgeDeletion(edges: GraphEdge[], edgeIds: string[]) {
  const deletedEdges = new Set(edgeIds);
  return edges.filter((edge) => !deletedEdges.has(edge.id) && !deletedEdges.has(edge.from) && !deletedEdges.has(edge.to));
}
