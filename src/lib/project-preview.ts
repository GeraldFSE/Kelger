export type PreviewNode = { id: string; label: string; kind: string; x: number; y: number };
export type PreviewEdge = { id: string; from_node_id: string; to_node_id: string };
export type ProjectPreview = { nodes: PreviewNode[]; edges: PreviewEdge[]; partial: boolean };

export function previewBounds(nodes: PreviewNode[]) {
  if (!nodes.length) return "0 0 640 280";
  const left = Math.min(...nodes.map(n => n.x)) - 100;
  const top = Math.min(...nodes.map(n => n.y)) - 60;
  const width = Math.max(320, Math.max(...nodes.map(n => n.x)) - left + 100);
  const height = Math.max(180, Math.max(...nodes.map(n => n.y)) - top + 60);
  return `${left} ${top} ${width} ${height}`;
}
