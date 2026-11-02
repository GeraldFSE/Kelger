"use client";

import { memo, useMemo } from "react";
import { Panel, useStore, type ReactFlowState } from "@xyflow/react";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { CANVAS_HEIGHT, CANVAS_WIDTH } from "@/lib/canvas";
import { getNodeLayout } from "@/lib/node-layout";
import { flowLanes, getFlowLayout } from "@/lib/flow-layout";

/** Matches the 3:2 minimap box in globals.css (150×100, 120×80 on small screens). */
const MINIMAP_SIZE = { width: 150, height: 100 };
const CANVAS_BOX = `M0,0h${CANVAS_WIDTH}v${CANVAS_HEIGHT}h${-CANVAS_WIDTH}z`;

const selectTransform = (state: ReactFlowState) => state.transform;
const selectWidth = (state: ReactFlowState) => state.width;
const selectHeight = (state: ReactFlowState) => state.height;

/** Shapes depend only on the model, so panning and zooming redraw just the view frame. */
const MiniMapModel = memo(function MiniMapModel({ nodes, edges }: { nodes: GraphNode[]; edges: GraphEdge[] }) {
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const positions = useMemo(() => {
    const result = new Map<string, { x: number; y: number }>(nodeById);
    const lanes = flowLanes(edges);
    for (const flow of edges.filter((edge) => edge.kind === "flow")) {
      const source = nodeById.get(flow.from), target = nodeById.get(flow.to);
      if (source && target) result.set(flow.id, getFlowLayout(source, target, lanes.get(flow.id)));
    }
    return result;
  }, [edges, nodeById]);
  return (
    <g>
      {edges.map((edge) => {
        const from = positions.get(edge.from);
        const to = positions.get(edge.to);
        if (!from || !to) return null;
        return <line key={edge.id} className={edge.kind === "flow" ? "canvas-minimap-flow" : "canvas-minimap-link"} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />;
      })}
      {nodes.map((node) => {
        const { width, height } = getNodeLayout(node);
        if (node.kind === "loop") return <circle key={node.id} className="react-flow__minimap-node" cx={node.x} cy={node.y} r={width / 2} />;
        return <rect key={node.id} className="react-flow__minimap-node" x={node.x - width / 2} y={node.y - height / 2} width={width} height={height} rx={node.kind === "cloud" ? height / 2 : 8} />;
      })}
    </g>
  );
});

/**
 * Overview of the whole working surface at one fixed scale: unlike React Flow's
 * MiniMap it never re-fits to the nodes or the view, so positions stay comparable.
 */
export function CanvasMiniMap({ nodes, edges }: { nodes: GraphNode[]; edges: GraphEdge[] }) {
  const [tx, ty, zoom] = useStore(selectTransform);
  const width = useStore(selectWidth);
  const height = useStore(selectHeight);
  const view = { x: -tx / zoom, y: -ty / zoom, width: width / zoom, height: height / zoom };
  return (
    <Panel position="bottom-right" className="react-flow__minimap canvas-minimap" style={MINIMAP_SIZE}>
      <svg className="react-flow__minimap-svg" viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`} role="img" aria-label="Canvas overview: the whole canvas, with the visible area outlined">
        <MiniMapModel nodes={nodes} edges={edges} />
        <path className="react-flow__minimap-mask" fillRule="evenodd" d={`${CANVAS_BOX}M${view.x},${view.y}h${view.width}v${view.height}h${-view.width}z`} />
        <rect className="canvas-minimap-view" x={view.x} y={view.y} width={view.width} height={view.height} vectorEffect="non-scaling-stroke" />
      </svg>
    </Panel>
  );
}
