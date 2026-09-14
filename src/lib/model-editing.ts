import type { GraphNode } from "@/lib/demo-model";
import { clampCanvasPoint } from "@/lib/canvas";
import { getNodeLayout } from "@/lib/node-layout";

export type NodeMove = { nodeId: string; position: { x: number; y: number } };

/** O(nodes + moves), last valid position wins. Send only actual changes. */
export function changedNodePositions(nodes: GraphNode[], moves: NodeMove[]): NodeMove[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const positions = new Map<string, NodeMove["position"]>();
  for (const { nodeId, position } of moves) {
    const node = byId.get(nodeId);
    if (node && Number.isFinite(position.x) && Number.isFinite(position.y)) {
      positions.set(nodeId, clampCanvasPoint(position, getNodeLayout(node)));
    }
  }
  return [...positions].flatMap(([nodeId, position]) => {
    const node = byId.get(nodeId)!;
    return node.x === position.x && node.y === position.y ? [] : [{ nodeId, position }];
  });
}

/** Preserve explicit undefined clears; omit unchanged fields from wire payloads. */
export function changedFields<T extends object>(current: T, patch: Partial<T>): Partial<T> {
  return Object.fromEntries(Object.entries(patch).filter(([key, value]) => current[key as keyof T] !== value)) as Partial<T>;
}
