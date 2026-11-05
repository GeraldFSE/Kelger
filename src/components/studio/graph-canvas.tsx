"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  BaseEdge,
  ConnectionMode,
  Controls,
  ControlButton,
  EdgeLabelRenderer,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  ViewportPortal,
  useReactFlow,
  useUpdateNodeInternals,
  useViewport,
  type Connection,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeChange,
  type NodeProps,
  type OnNodeDrag,
  type OnNodesChange,
  type OnEdgesChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Focus, Maximize2, Minimize2, Minus, Plus } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { isPhysicalFlowConnection, MAX_ARROW_CURVE, type GraphEdge, type GraphNode } from "@/lib/demo-model";
import { CANVAS_HEIGHT, CANVAS_WIDTH, GRID_SIZE, getModelCenter, getCanvasBoundarySides, getPanBoundarySides, snapCanvasPoint, type CanvasBoundarySide } from "@/lib/canvas";
import { getPresenceTextColor, type RemoteCursor, type RemoteNodePreview, type RemoteNodeSelection } from "@/lib/collaborative-session";
import { getNodeLayout } from "@/lib/node-layout";
import { clampLoopSize, loopArrowGeometry, loopSizeFromDrag } from "@/lib/loop-marker";
import { shadowDisplayLabel } from "@/lib/shadow-variables";
import { flowLanes, flowSourceBounds, getFlowLayout, getValveAdornment } from "@/lib/flow-layout";
import { arrowWithClearance, curveAfterDrag, polarityAnchor } from "@/lib/arrow-curve";
import { sparklinePoints, type SliderRange } from "@/lib/synthesim";
import type { VisibleCanvasBounds } from "@/lib/node-placement";
import { horizontalScrollDelta } from "@/lib/canvas-scroll";
import { cursorCanvasPosition, visibleCursorPosition } from "@/lib/cursor-position";
import { CanvasMiniMap } from "@/components/studio/canvas-minimap";

type GraphCanvasProps = {
  viewportBoundsRef?: RefObject<(() => VisibleCanvasBounds | null) | null>;
  nodes: GraphNode[];
  edges: GraphEdge[];
  selectedId: string;
  onSelect: (id: string, position?: { x: number; y: number }) => void;
  onSelectionChange?: (selection: { nodeIds: string[]; edgeIds: string[] }) => void;
  onFlowLabelSave?: (id: string, label: string) => void;
  onFlowEditStart?: () => void;
  onNodeDoubleClick?: (id: string) => void;
  editingNodeId?: string;
  onNodeEditCancel?: (id: string) => void;
  onNodeLabelSave?: (id: string, label: string) => void;
  onLoopResize?: (id: string, size: number) => void;
  onNodeLabelDraftChange?: (id: string, label: string) => void;
  onCanvasClick?: (point: { x: number; y: number }) => void;
  onNodesMove?: (moves: Array<{ nodeId: string; position: { x: number; y: number } }>) => void;
  onNodeMovePreview?: (moves: Array<{ nodeId: string; position: { x: number; y: number } }> | null) => void;
  onNodeContextMenu?: (id: string, position: { x: number; y: number }) => void;
  onConnect?: (connection: Connection) => void;
  selectedEdgeId?: string;
  onEdgeSelect?: (id: string, position: { x: number; y: number }) => void;
  onEdgeContextMenu?: (id: string, position: { x: number; y: number }) => void;
  onDelete?: (nodeIds: string[], edgeIds: string[]) => void;
  cursors?: Record<string, RemoteCursor>;
  remoteSelections?: Record<string, RemoteNodeSelection>;
  remoteNodePreviews?: Record<string, RemoteNodePreview>;
  remoteEdgePreviews?: Record<string, { edgeId: string; curve: number; updatedAt: number }>;
  onCursorMove?: (point: { x: number; y: number } | null) => void;
  highlightedNodeIds?: string[];
  highlightedEdgeIds?: string[];
  simulationNodeIds?: string[];
  simulationEdgeIds?: string[];
  errorNodeIds?: string[];
  errorEdgeIds?: string[];
  /** Changing `token` pans/zooms the viewport to fit the listed nodes. */
  focusRequest?: { nodeIds: string[]; token: number } | null;
  /** Bumped to centre the view on the whole model (the canvas centre when empty), e.g. after an import. */
  centerRequest?: number;
  onSelectedNodePositionChange?: (position: { x: number; y: number; width: number; height: number } | null) => void;
  /** A causal arrow's curvature handle was dragged. */
  onEdgeCurveChange?: (id: string, curve: number) => void;
  onEdgeCurvePreview?: (id: string | null, curve?: number) => void;
  /** Live slider simulation: sliders under constants, sparklines on every computed element. */
  synthesim?: { overrides: Record<string, number>; series: Record<string, number[]>; onSlide: (id: string, value: number) => void; ranges: Record<string, SliderRange> };
};

type SystemNodeData = {
  graphNode: GraphNode;
  onSelect: (id: string, position?: { x: number; y: number }) => void;
  isEditing: boolean;
  onEditCancel?: (id: string) => void;
  onLabelSave?: (id: string, label: string) => void;
  onDraftLabelChange?: (id: string, label: string) => void;
  onContextMenu?: (id: string, position: { x: number; y: number }) => void;
  isHighlighted: boolean;
  isSimulationActive: boolean;
  isErrorHighlighted: boolean;
  remoteSelections: Array<Pick<RemoteNodeSelection, "memberId" | "label" | "color">>;
  /** What the node shows when it is not its own label: a shadow's `<Original>`. */
  displayLabel?: string;
  /** Loop markers: save a new diameter after the resize dot is dragged. */
  onLoopResize?: (id: string, size: number) => void;
};

type FlowNode = Node<SystemNodeData, "system">;
type ValveFlowNode = Node<{ label: string; sourceBounds: { x: number; y: number; width: number; height: number }; onChoose: (position: { x: number; y: number }) => void }, "valve">;
type CanvasNode = FlowNode | ValveFlowNode;
type FlowEdge = Edge<{ kind?: GraphEdge["kind"]; polarity?: GraphEdge["polarity"]; connectionStyle?: GraphEdge["connectionStyle"]; curve?: number; onCurveChange?: (id: string, curve: number) => void; onCurvePreview?: (id: string | null, curve?: number) => void; remoteSelectionColor?: string }>;

type DragPreview = {
  nodeId: string;
  x: number;
  y: number;
};

type NodeRect = {
  node: GraphNode;
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  centerX: number;
  centerY: number;
};

type GapMeasurement = {
  orientation: "horizontal" | "vertical";
  start: number;
  end: number;
  cross: number;
  labelX: number;
  labelY: number;
  textAnchor: "middle" | "start";
};

type AlignmentGuide = {
  axis: "x" | "y";
  anchor: "left" | "center" | "right";
  value: number;
  start: number;
  end: number;
  matches: NodeRect[];
};

const ALIGNMENT_TOLERANCE = 10;
const MEASUREMENT_MIN_GAP = 8;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.5;

function getNodeRect(node: GraphNode, center: { x: number; y: number }): NodeRect {
  const { width, height } = getNodeLayout(node);
  return {
    node,
    width,
    height,
    left: center.x - width / 2,
    right: center.x + width / 2,
    top: center.y - height / 2,
    bottom: center.y + height / 2,
    centerX: center.x,
    centerY: center.y,
  };
}

function intervalOverlap(startA: number, endA: number, startB: number, endB: number) {
  return Math.max(0, Math.min(endA, endB) - Math.max(startA, startB));
}

function SystemNode({ data, selected, positionAbsoluteX, positionAbsoluteY }: NodeProps<FlowNode>) {
  const { graphNode } = data;
  const { screenToFlowPosition } = useReactFlow();
  // Loop markers resize from one dot; the preview grows about the centre and the size is saved on release.
  const [loopDragSize, setLoopDragSize] = useState<number | null>(null);
  const loopDrag = useRef<{ pointerId: number; latest: number } | null>(null);
  const [draftLabel, setDraftLabel] = useState(graphNode.label);
  const layoutNode = data.isEditing ? { ...graphNode, label: draftLabel } : graphNode;
  const { width, height } = getNodeLayout(layoutNode);
  const labelInputRef = useRef<HTMLTextAreaElement>(null);
  const committedLabelRef = useRef(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setDraftLabel(graphNode.label);
      if (!data.isEditing) return;
      labelInputRef.current?.focus();
      labelInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [data.isEditing, graphNode.id, graphNode.label]);

  useEffect(() => {
    committedLabelRef.current = false;
  }, [data.isEditing, graphNode.id]);

  function saveDraft() {
    if (committedLabelRef.current) return;
    committedLabelRef.current = true;
    data.onLabelSave?.(graphNode.id, draftLabel);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (data.isEditing) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      data.onSelect(graphNode.id);
    }
  }

  return (
    <div
      className={`graph-node graph-node--${graphNode.kind} ${selected ? "is-selected" : ""} ${data.remoteSelections.length ? "is-remote-selected" : ""} ${data.isHighlighted ? "is-ai-highlighted" : ""} ${data.isSimulationActive ? "is-simulation-active" : ""} ${data.isErrorHighlighted ? "is-error-highlighted" : ""}`}
      style={{ width, height, "--remote-selection-color": data.remoteSelections[0]?.color ?? "#555" } as CSSProperties}
      role="button"
      tabIndex={0}
      aria-label={`${graphNode.kind === "cloud" ? "Select cloud (source or sink)" : graphNode.kind === "loop" ? `Select ${graphNode.loopDirection === "counterclockwise" ? "counter-clockwise" : "clockwise"} loop ${graphNode.label}` : graphNode.kind === "shadow" ? `Select hidden variable ${data.displayLabel ?? graphNode.label}` : `Select ${graphNode.label}`}${data.remoteSelections.length ? `. Selected by ${data.remoteSelections.map((member) => member.label).join(", ")}` : ""}`}
      onClick={(event) => {
        event.stopPropagation();
        data.onSelect(graphNode.id, { x: event.clientX, y: event.clientY });
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        data.onContextMenu?.(graphNode.id, { x: event.clientX, y: event.clientY });
      }}
      onKeyDown={handleKeyDown}
    >
      {data.remoteSelections.length ? <span className="graph-node-collaborator-selections" aria-hidden="true">{data.remoteSelections.slice(0, 2).map((member) => <span key={member.memberId} className="graph-node-collaborator-selection" style={{ backgroundColor: member.color }}>{member.label}</span>)}{data.remoteSelections.length > 2 ? <span className="graph-node-collaborator-selection graph-node-collaborator-selection--overflow">+{data.remoteSelections.length - 2}</span> : null}</span> : null}
      {graphNode.kind === "shadow" || graphNode.kind === "loop" ? null : <Handle type="target" position={Position.Top} id="target-top" className="system-node-handle" />}
      {graphNode.kind === "shadow" || graphNode.kind === "loop" ? null : <Handle type="target" position={Position.Left} id="target-left" className="system-node-handle" />}
      {/* A shadow only gives, as in Vensim: it has no target handle, so no arrow can end on it. */}
      {graphNode.kind === "loop" ? null : <Handle type="source" position={Position.Bottom} id="source-bottom" className="system-node-handle" />}
      {graphNode.kind === "loop" ? null : <Handle type="source" position={Position.Right} id="source-right" className="system-node-handle" />}
      {/* Hidden handles so a flow pipe can leave or enter on any side; learners still drag from the four visible ones. */}
      {graphNode.kind === "loop" ? null : <Handle type="source" position={Position.Top} id="source-top" className="system-node-handle system-node-handle--auto" />}
      {graphNode.kind === "loop" ? null : <Handle type="source" position={Position.Left} id="source-left" className="system-node-handle system-node-handle--auto" />}
      {graphNode.kind === "shadow" || graphNode.kind === "loop" ? null : <Handle type="target" position={Position.Right} id="target-right" className="system-node-handle system-node-handle--auto" />}
      {graphNode.kind === "shadow" || graphNode.kind === "loop" ? null : <Handle type="target" position={Position.Bottom} id="target-bottom" className="system-node-handle system-node-handle--auto" />}
      {graphNode.kind === "cloud" ? (
        <svg className="graph-cloud-shape" viewBox="0 0 112 56" aria-hidden="true" focusable="false">
          <path d="M0 28C0 18 8 12 18 12C22 12 26 13 29 15C32 6 43 0 56 0C69 0 80 6 83 15C86 13 90 12 94 12C104 12 112 18 112 28C112 39 104 48 93 48H86C82 53 77 56 70 56H42C35 56 30 53 26 48H19C8 48 0 39 0 28Z" />
        </svg>
      ) : null}
      {graphNode.kind === "loop" ? (() => {
        // Vensim's loop marker: a circular arrow turning the chosen way, its label inside. Loops take no arrows, so they have no connection dots.
        const size = loopDragSize ?? width;
        const inset = (width - size) / 2;
        const { arc, head } = loopArrowGeometry(size, graphNode.loopDirection ?? "clockwise");
        const dot = size / 2 + (size / 2 - 5) * Math.SQRT1_2;
        const resize = (next: number) => data.onLoopResize?.(graphNode.id, clampLoopSize(next));
        return (
          <>
            <svg className="graph-loop-arrow" viewBox={`0 0 ${size} ${size}`} style={{ left: inset, top: inset, width: size, height: size }} aria-hidden="true" focusable="false">
              <path d={arc} fill="none" />
              <path d={head} className="graph-loop-arrow-head" />
            </svg>
            {selected ? (
              <button
                type="button"
                className="graph-loop-resize nodrag nopan"
                style={{ left: inset + dot, top: inset + dot }}
                aria-label={`Resize loop ${graphNode.label}`}
                title="Drag to resize · arrow keys to adjust"
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.preventDefault();
                  event.stopPropagation();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  loopDrag.current = { pointerId: event.pointerId, latest: width };
                  setLoopDragSize(width);
                }}
                onPointerMove={(event) => {
                  const drag = loopDrag.current;
                  if (!drag || drag.pointerId !== event.pointerId) return;
                  event.stopPropagation();
                  drag.latest = loopSizeFromDrag({ x: graphNode.x, y: graphNode.y }, screenToFlowPosition({ x: event.clientX, y: event.clientY }));
                  setLoopDragSize(drag.latest);
                }}
                onPointerUp={(event) => {
                  const drag = loopDrag.current;
                  if (!drag || drag.pointerId !== event.pointerId) return;
                  event.stopPropagation();
                  loopDrag.current = null;
                  setLoopDragSize(null);
                  if (drag.latest !== width) resize(drag.latest);
                }}
                onPointerCancel={() => { loopDrag.current = null; setLoopDragSize(null); }}
                onClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  const step = event.shiftKey ? 16 : 4;
                  if (event.key === "ArrowUp" || event.key === "ArrowRight") { event.preventDefault(); resize(width + step); }
                  if (event.key === "ArrowDown" || event.key === "ArrowLeft") { event.preventDefault(); resize(width - step); }
                }}
              />
            ) : null}
          </>
        );
      })() : null}
      {data.isErrorHighlighted ? <span className="graph-node-error-tag" aria-hidden="true">Error</span> : null}
      {graphNode.kind === "cloud" ? null : data.isEditing ? (
        <Textarea
          ref={labelInputRef}
          className="graph-node-inline-input"
          value={draftLabel}
          rows={Math.max(1, draftLabel.split(/\r?\n/).length)}
          aria-label={`Edit ${graphNode.label}`}
          spellCheck={false}
          onChange={(event) => {
            const nextLabel = event.target.value;
            setDraftLabel(nextLabel);
            data.onDraftLabelChange?.(graphNode.id, nextLabel);
          }}
          onBlur={saveDraft}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") {
              event.preventDefault();
              setDraftLabel(graphNode.label);
              data.onEditCancel?.(graphNode.id);
              return;
            }
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              saveDraft();
            }
          }}
        />
      ) : <>
        <span className={`graph-node-label ${graphNode.kind !== "loop" ? "graph-node-label-placeholder" : ""}`}>{data.displayLabel ?? graphNode.label}</span>
        {graphNode.kind !== "loop" ? <EdgeLabelRenderer>
          <div aria-hidden="true" className={`graph-node graph-node--${graphNode.kind} graph-name-overlay`} style={{ width, height, left: positionAbsoluteX, top: positionAbsoluteY }}>
            <span className="graph-node-label model-name-halo">{data.displayLabel ?? graphNode.label}</span>
          </div>
        </EdgeLabelRenderer> : null}
      </>}
      {/* Elements show only their name on the diagram, as in Vensim; values and equations live in the equation editor. */}
    </div>
  );
}

const SPARK_W = 64;
const SPARK_H = 24;

/**
 * "Simulate on each slider change" overlay: a slider under every constant and
 * an axis-free sparkline on every stock, flow and computed variable, all in
 * canvas coordinates so they pan and zoom with the graph.
 */
function SynthesimOverlay({ nodes, edges, valveCenters, synthesim }: { nodes: GraphNode[]; edges: GraphEdge[]; valveCenters: Map<string, { x: number; y: number }>; synthesim: NonNullable<GraphCanvasProps["synthesim"]> }) {
  const format = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(value);
  return (
    <>
      {nodes.map((node) => {
        const value = synthesim.overrides[node.id];
        const range = synthesim.ranges[node.id];
        if (value === undefined || !range) return null;
        const { width: nodeWidth, height } = getNodeLayout(node);
        const width = Math.max(150, nodeWidth);
        return (
          <div key={`slider-${node.id}`} className="synthesim-slider" style={{ left: node.x - width / 2, top: node.y + height / 2 + 6, width }} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
            <input type="range" min={range.min} max={range.max} step={range.step} value={value} aria-label={`${node.label} slider`} aria-valuetext={`${format(value)}${node.units ? ` ${node.units}` : ""}`} onChange={(event) => synthesim.onSlide(node.id, Number(event.target.value))} onKeyDown={(event) => event.stopPropagation()} />
            {/* Vensim layout: range ends beneath the track, the current value and units centred between them. */}
            <div className="synthesim-slider-scale" aria-hidden="true">
              <span>{format(range.min)}</span>
              <span className="synthesim-slider-value"><strong>{format(value)}</strong>{node.units ? <small>{node.units}</small> : null}</span>
              <span>{format(range.max)}</span>
            </div>
          </div>
        );
      })}
      {nodes.map((node) => {
        const values = synthesim.series[node.id];
        if (!values || node.kind === "cloud" || node.kind === "loop") return null;
        const { width, height } = getNodeLayout(node);
        return <Sparkline key={`spark-${node.id}`} label={node.label} values={values} left={node.x + width / 2 - SPARK_W - 6} top={node.y - height / 2 + 4} />;
      })}
      {edges.map((edge) => {
        const values = synthesim.series[edge.id];
        const center = valveCenters.get(edge.id);
        if (!values || !center) return null;
        return <Sparkline key={`spark-${edge.id}`} label={edge.label?.trim() || "Flow"} values={values} left={center.x + 34} top={center.y - SPARK_H / 2} />;
      })}
    </>
  );
}

function Sparkline({ label, values, left, top }: { label: string; values: number[]; left: number; top: number }) {
  return (
    <svg className="synthesim-sparkline" style={{ left, top }} width={SPARK_W} height={SPARK_H} viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} role="img" aria-label={`${label} over time`}>
      <polyline points={sparklinePoints(values, SPARK_W, SPARK_H)} fill="none" stroke="#111111" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Invisible anchor at a flow's valve so a causal arrow can end on the flow (an information link into the rate). */
export const VALVE_NODE_PREFIX = "valve:";
export const valveNodeId = (edgeId: string) => `${VALVE_NODE_PREFIX}${edgeId}`;
export const flowIdFromValve = (nodeId: string) => nodeId.startsWith(VALVE_NODE_PREFIX) ? nodeId.slice(VALVE_NODE_PREFIX.length) : null;

function ValveNode({ id, width = 0, height = 0, data }: NodeProps<ValveFlowNode>) {
  const bounds = data.sourceBounds;
  const updateNodeInternals = useUpdateNodeInternals();
  useEffect(() => { updateNodeInternals(id); }, [id, bounds.x, bounds.y, bounds.width, bounds.height, updateNodeInternals]);
  return (
    <div className="graph-valve-anchor" style={{ width, height }}>
      <button type="button" className="flow-valve-choose nodrag nopan" aria-label={`Select flow ${data.label}`} onClick={(event) => { event.stopPropagation(); const rect = event.currentTarget.getBoundingClientRect(); data.onChoose({ x: rect.right, y: rect.bottom }); }} />
      <Handle type="source" position={Position.Right} id="source" className="flow-valve-drag" aria-label={`Connect from ${data.label}`} onClick={(event) => { event.stopPropagation(); data.onChoose({ x: event.clientX, y: event.clientY }); }} />
      {[Position.Top, Position.Left, Position.Right, Position.Bottom].map((side) => <Handle key={side} type="source" position={side} id={`source-${side}`} aria-label={`Connect from ${data.label}`} className="system-node-handle flow-source-handle" style={{ left: width / 2 + bounds.x + (side === Position.Left ? -bounds.width / 2 : side === Position.Right ? bounds.width / 2 : 0), top: height / 2 + bounds.y + (side === Position.Top ? -bounds.height / 2 : side === Position.Bottom ? bounds.height / 2 : 0), transform: "translate(-50%, -50%)" }} />)}
      <Handle type="target" position={Position.Top} id="target-top" className="system-node-handle system-node-handle--auto" />
      <Handle type="target" position={Position.Left} id="target-left" className="system-node-handle system-node-handle--auto" />
      <Handle type="target" position={Position.Right} id="target-right" className="system-node-handle system-node-handle--auto" />
      <Handle type="target" position={Position.Bottom} id="target-bottom" className="system-node-handle system-node-handle--auto" />
    </div>
  );
}

const nodeTypes = { system: SystemNode, valve: ValveNode };

type FlowPipeEdgeData = { isEditing?: boolean; name?: string; onRename?: (id: string, label?: string) => void; onStartRename?: (id: string) => void; layout?: ReturnType<typeof getFlowLayout>; connectionStyle?: GraphEdge["connectionStyle"]; label?: string; polarity?: GraphEdge["polarity"]; stroke?: string; strokeWidth?: number; errorHighlighted?: boolean; remoteSelectionColor?: string };

/**
 * Vensim-style flow: a hollow double-line pipe, an upright valve at the
 * midpoint with the rate name beneath it, and a filled arrowhead at the stock
 * or cloud it feeds. Shared geometry keeps causal targets on the same valve.
 */
/** Filled arrowhead pointing into the target along the side its handle faces. */
function flowArrowhead(x: number, y: number, side: Position, length = 18, width = 16) {
  const half = width / 2;
  switch (side) {
    case Position.Top: return `${x},${y} ${x - half},${y - length} ${x + half},${y - length}`;
    case Position.Bottom: return `${x},${y} ${x - half},${y + length} ${x + half},${y + length}`;
    case Position.Left: return `${x},${y} ${x - length},${y - half} ${x - length},${y + half}`;
    default: return `${x},${y} ${x + length},${y - half} ${x + length},${y + half}`;
  }
}

function FlowPipeEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected }: EdgeProps<Edge<FlowPipeEdgeData>>) {
  const [draft, setDraft] = useState<string | null>(null);
  const finished = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (data?.isEditing) { finished.current = false; inputRef.current?.focus(); inputRef.current?.select(); }
  }, [data?.isEditing]);
  function finishRename(save: boolean) {
    if (finished.current) return;
    finished.current = true;
    data?.onRename?.(id, save ? (draft ?? data.name ?? "").trim() : undefined);
    setDraft(null);
  }
  if (data?.layout) ({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition } = data.layout);
  const params = { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition };
  // A pipe runs straight between the facing sides of its endpoints, as in Vensim; a stepped fallback keeps it readable when they are offset.
  const aligned = Math.abs(sourceX - targetX) < 1 || Math.abs(sourceY - targetY) < 1;
  const [path, labelX, labelY] = data?.layout ? [data.layout.path, data.layout.x, data.layout.y] : aligned ? getStraightPath(params) : getSmoothStepPath({ ...params, borderRadius: 8 });
  const valveHorizontal = data?.layout?.valveHorizontal ?? Math.abs(targetX - sourceX) >= Math.abs(targetY - sourceY);
  const adornment = getValveAdornment(valveHorizontal, data?.layout?.labelSide);
  const stroke = data?.stroke ?? "#8a8a8a";
  const outer = data?.strokeWidth ?? 2;
  return (
    <>
      {/* Outer stroke is the pipe wall; the white inner stroke hollows it out. */}
      <BaseEdge id={id} path={path} style={{ stroke, strokeWidth: outer + 6, strokeDasharray: data?.errorHighlighted ? "7 4" : undefined }} />
      <path d={path} className="flow-pipe-inner" fill="none" stroke="#ffffff" strokeWidth={outer + 6 - 2 * outer} pointerEvents="none" />
      <polygon points={flowArrowhead(targetX, targetY, targetPosition)} fill={stroke} stroke={stroke} strokeWidth={1} strokeLinejoin="round" pointerEvents="none" />
      {data?.polarity ? (() => {
        // The sign sits to the right of the arrowhead's midpoint (the head is 18 px long, tip at the target).
        const vertical = targetPosition === Position.Top || targetPosition === Position.Bottom;
        const back = targetPosition === Position.Top || targetPosition === Position.Left ? -1 : 1;
        const midX = vertical ? targetX : targetX + back * 9;
        const midY = vertical ? targetY + back * 9 : targetY;
        // A horizontal pipe's right side is inside the target for a left-to-right flow, so lift the sign slightly there.
        const x = midX + 15;
        const y = vertical ? midY : midY - 12;
        return <text x={x} y={y} className="flow-polarity" textAnchor="middle" dominantBaseline="middle" fill={stroke} pointerEvents="none" aria-label={data.polarity === "+" ? "positive" : "negative"}>{data.polarity === "-" ? "−" : "+"}</text>;
      })() : null}
      <EdgeLabelRenderer>
        <div className={`flow-valve ${selected ? "is-selected" : ""}`} style={{ width: valveHorizontal ? 22 : 30, height: valveHorizontal ? 30 : 22, transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}>
          {/* The valve's pinch is perpendicular to the pipe: an hourglass on a horizontal pipe, a bowtie on a vertical one. */}
          {valveHorizontal ? (
            <svg width="22" height="30" viewBox="0 0 22 30" focusable="false">
              <path d="M2 2 L11 15 L20 2 Z M2 28 L11 15 L20 28 Z" fill="#ffffff" stroke={stroke} strokeWidth={outer} strokeLinejoin="round" />
            </svg>
          ) : (
            <svg width="30" height="22" viewBox="0 0 30 22" focusable="false">
              <path d="M2 2 L15 11 L2 20 Z M28 2 L15 11 L28 20 Z" fill="#ffffff" stroke={stroke} strokeWidth={outer} strokeLinejoin="round" />
            </svg>
          )}
        </div>
        {data?.label ? <span onDoubleClick={(event) => { event.stopPropagation(); data.onStartRename?.(id); }} className="flow-valve-label model-name-halo nodrag nopan" style={{ left: labelX - adornment.width / 2 + adornment.labelLeft, top: labelY - adornment.height / 2 + adornment.labelTop, transform: adornment.labelTransform, color: data.errorHighlighted ? "#b42318" : "#111111" }}>{data.isEditing ? <Textarea ref={inputRef} className="flow-name-input nodrag nopan" aria-label="Flow name" rows={1} value={draft ?? data.name ?? ""} onChange={(event) => setDraft(event.target.value)} onBlur={() => finishRename(true)} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") { event.preventDefault(); finishRename(true); } if (event.key === "Escape") { event.preventDefault(); finishRename(false); } }} /> : data.label}</span> : null}
      </EdgeLabelRenderer>
    </>
  );
}

type CausalArrowEdgeData = { label?: string; polarity?: GraphEdge["polarity"]; curve?: number; stroke?: string; strokeWidth?: number; errorHighlighted?: boolean; remoteSelectionColor?: string; onCurveChange?: (id: string, curve: number) => void; onCurvePreview?: (id: string | null, curve?: number) => void };

/**
 * Causal arrow: a straight line between the facing sides of its ends, bent
 * into a quadratic curve by dragging the small circle at its midpoint. The
 * polarity sign sits beside the arrowhead, as in Vensim; an error tag stays at
 * the midpoint.
 */
function CausalArrowEdge({ id, sourceX, sourceY, targetX, targetY, markerEnd, data, selected }: EdgeProps<Edge<CausalArrowEdgeData>>) {
  const { screenToFlowPosition } = useReactFlow();
  const [dragCurve, setDragCurve] = useState<number | null>(null);
  const curveDrag = useRef<{ pointerId: number; original: number; latest: number; start: { x: number; y: number }; normal: { x: number; y: number } } | null>(null);
  const curve = dragCurve ?? data?.curve ?? 0;
  const dx = targetX - sourceX;
  const dy = targetY - sourceY;
  const length = Math.hypot(dx, dy) || 1;
  // Unit normal to the chord; the curve offset is measured along it.
  const nx = -dy / length;
  const ny = dx / length;
  const midX = (sourceX + targetX) / 2;
  const midY = (sourceY + targetY) / 2;
  // A quadratic curve passes through mid + n·curve/2 when its control point is mid + n·curve.
  const controlX = midX + nx * curve;
  const controlY = midY + ny * curve;
  const { path } = arrowWithClearance({ x: sourceX, y: sourceY }, { x: controlX, y: controlY }, { x: targetX, y: targetY });
  const sign = polarityAnchor({ x: sourceX, y: sourceY }, { x: controlX, y: controlY }, { x: targetX, y: targetY });
  const apexX = midX + nx * curve / 2;
  const apexY = midY + ny * curve / 2;
  const stroke = data?.stroke ?? "#8a8a8a";

  function startCurveDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    curveDrag.current = { pointerId: event.pointerId, original: curve, latest: curve, start: screenToFlowPosition({ x: event.clientX, y: event.clientY }), normal: { x: nx, y: ny } };
    setDragCurve(curve);
  }

  function moveCurveDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = curveDrag.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    event.stopPropagation();
    drag.latest = curveAfterDrag(drag.original, drag.start, screenToFlowPosition({ x: event.clientX, y: event.clientY }), drag.normal);
    setDragCurve(drag.latest);
    data?.onCurvePreview?.(id, drag.latest);
  }

  function finishCurveDrag(event: ReactPointerEvent<HTMLButtonElement>, save: boolean) {
    const drag = curveDrag.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    event.stopPropagation();
    curveDrag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setDragCurve(null);
    data?.onCurvePreview?.(null);
    if (save && drag.latest !== drag.original) data?.onCurveChange?.(id, Math.abs(drag.latest) < 4 ? 0 : drag.latest);
  }

  return (
    <>
      <BaseEdge id={id} path={path} style={{ opacity: 0 }} />
      <EdgeLabelRenderer>
        {/* Paint the whole arrow in the foreground, including over selected
            nodes and pipes. The invisible BaseEdge retains the hit area. */}
        <svg className="causal-arrow-foreground" width="1" height="1" aria-hidden="true" focusable="false">
          <path d={path} fill="none" stroke={stroke} strokeWidth={data?.strokeWidth ?? 1.6} strokeDasharray={data?.errorHighlighted ? "7 4" : undefined} strokeLinecap="round" />
        </svg>
        <svg className="causal-arrow-head" width="1" height="1" aria-hidden="true" focusable="false">
          <path d={path} fill="none" stroke="none" markerEnd={markerEnd} />
        </svg>
        <div className={`causal-arrow-mid ${selected ? "is-selected" : ""} ${dragCurve !== null ? "is-dragging" : ""}`} style={{ transform: `translate(-50%, -50%) translate(${apexX}px, ${apexY}px)` }}>
          <button type="button" className="causal-arrow-curve-handle nodrag nopan" aria-label="Adjust arrow curve" title="Drag to curve · arrow keys to adjust · 0 to straighten" onPointerDown={startCurveDrag} onPointerMove={moveCurveDrag} onPointerUp={(event) => finishCurveDrag(event, true)} onPointerCancel={(event) => finishCurveDrag(event, false)} onLostPointerCapture={(event) => finishCurveDrag(event, false)} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => {
            event.stopPropagation();
            const step = event.shiftKey ? 40 : 10;
            if (event.key === "ArrowUp" || event.key === "ArrowRight") { event.preventDefault(); data?.onCurveChange?.(id, Math.min(MAX_ARROW_CURVE, curve + step)); }
            if (event.key === "ArrowDown" || event.key === "ArrowLeft") { event.preventDefault(); data?.onCurveChange?.(id, Math.max(-MAX_ARROW_CURVE, curve - step)); }
            if (event.key === "0") { event.preventDefault(); data?.onCurveChange?.(id, 0); }
          }} />
          {data?.errorHighlighted ? <span className="causal-arrow-label" style={{ color: "#b42318", transform: `translate(${nx * 16}px, ${ny * 16}px)` }}>Error</span> : null}
        </div>
        {data?.polarity ? (
          <span className="causal-arrow-polarity" aria-label={data.polarity === "-" ? "negative link" : "positive link"} style={{ color: data?.errorHighlighted ? "#b42318" : stroke, transform: `translate(-50%, -50%) translate(${sign.x}px, ${sign.y}px)` }}>{data.polarity === "-" ? "−" : "+"}</span>
        ) : null}
      </EdgeLabelRenderer>
    </>
  );
}

const edgeTypes = { flow: FlowPipeEdge, causal: CausalArrowEdge };

/** Facing handles for two points, so a pipe (or an arrow into a valve) leaves and enters on the sides that face each other. */
function flowHandles(source: { x: number; y: number } | undefined, target: { x: number; y: number } | undefined): { sourceHandle?: string; targetHandle?: string } {
  if (!source || !target) return {};
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? { sourceHandle: "source-right", targetHandle: "target-left" } : { sourceHandle: "source-left", targetHandle: "target-right" };
  return dy >= 0 ? { sourceHandle: "source-bottom", targetHandle: "target-top" } : { sourceHandle: "source-top", targetHandle: "target-bottom" };
}

export function GraphCanvas(props: GraphCanvasProps) {
  return (
    <ReactFlowProvider>
      <GraphCanvasInner {...props} />
    </ReactFlowProvider>
  );
}

function GraphCanvasInner({ onFlowLabelSave, onFlowEditStart, synthesim, onEdgeCurveChange, onEdgeCurvePreview, viewportBoundsRef, nodes, edges, selectedId, onNodeDoubleClick, editingNodeId = "", onSelect, onSelectionChange, onNodeEditCancel, onNodeLabelSave, onLoopResize, onNodeLabelDraftChange, onCanvasClick, onNodesMove, onNodeMovePreview, onNodeContextMenu, onConnect, selectedEdgeId, onEdgeSelect, onEdgeContextMenu, onDelete, cursors = {}, remoteSelections = {}, remoteNodePreviews = {}, remoteEdgePreviews = {}, onCursorMove, highlightedNodeIds = [], highlightedEdgeIds = [], simulationNodeIds = [], simulationEdgeIds = [], errorNodeIds = [], errorEdgeIds = [], focusRequest = null, centerRequest = 0, onSelectedNodePositionChange }: GraphCanvasProps) {
  const { fitView, getZoom, getViewport, screenToFlowPosition, setCenter, zoomIn, zoomOut } = useReactFlow();
  const viewport = useViewport();
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const updateSize = () => setCanvasSize({ width: canvas.clientWidth, height: canvas.clientHeight });
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const normalizeShiftWheel = (event: WheelEvent) => {
      const deltaX = horizontalScrollDelta(event);
      const target = event.target;
      if (deltaX === null || !(target instanceof Element) || target.closest(".nowheel, input, textarea, [contenteditable=true]")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      // Keep React Flow's bounds/speed/viewport handling. Clear Shift on the
      // forwarded wheel so Windows does not remap the normalized delta twice.
      target.dispatchEvent(new WheelEvent("wheel", {
        bubbles: true, cancelable: true, deltaX, deltaY: 0,
        deltaMode: event.deltaMode, clientX: event.clientX, clientY: event.clientY,
      }));
    };
    canvas.addEventListener("wheel", normalizeShiftWheel, { capture: true, passive: false });
    return () => canvas.removeEventListener("wheel", normalizeShiftWheel, true);
  }, []);
  useEffect(() => {
    if (!viewportBoundsRef) return;
    viewportBoundsRef.current = () => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect?.width || !rect.height) return null;
      const start = screenToFlowPosition({ x: rect.left, y: rect.top });
      const end = screenToFlowPosition({ x: rect.right, y: rect.bottom });
      return { left: start.x, top: start.y, right: end.x, bottom: end.y };
    };
    return () => { viewportBoundsRef.current = null; };
  }, [screenToFlowPosition, viewportBoundsRef]);
  const limitNoticeTimerRef = useRef<number | null>(null);
  const zoomNoticeCheckTimerRef = useRef<number | null>(null);
  const selectedNodePositionTimerRef = useRef<number | null>(null);
  const dragPositionsRef = useRef(new Map<string, { x: number; y: number }>());
  const pendingDragCommitRef = useRef(new Map<string, { x: number; y: number }>());
  const dragSessionActiveRef = useRef(false);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);
  const [dragPositions, setDragPositions] = useState<Map<string, { x: number; y: number }>>(new Map());
  const displayPositions = useMemo(() => {
    const positions = new Map<string, { x: number; y: number }>();
    Object.values(remoteNodePreviews).forEach((preview) => preview.nodePositions.forEach(({ nodeId, position }) => positions.set(nodeId, position)));
    dragPositions.forEach((position, nodeId) => positions.set(nodeId, position));
    return positions;
  }, [dragPositions, remoteNodePreviews]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [limitNotice, setLimitNotice] = useState<"minZoom" | "maxZoom" | "canvasEdge" | null>(null);
  const [panBoundarySides, setPanBoundarySides] = useState<CanvasBoundarySide[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => selectedId ? new Set([selectedId]) : new Set());
  const [editingFlowId, setEditingFlowId] = useState("");
  const edgeClickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (edgeClickTimer.current) clearTimeout(edgeClickTimer.current); }, []);
  const startFlowRename = useCallback((id: string) => {
    if (edgeClickTimer.current) clearTimeout(edgeClickTimer.current);
    onFlowEditStart?.();
    setEditingFlowId(id);
  }, [onFlowEditStart]);
  const finishFlowRename = useCallback((id: string, label?: string) => {
    if (label && label !== edges.find((edge) => edge.id === id)?.label) onFlowLabelSave?.(id, label);
    setEditingFlowId("");
  }, [edges, onFlowLabelSave]);
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<Set<string>>(() => new Set(selectedEdgeId ? [selectedEdgeId] : []));
  const [draftLabels, setDraftLabels] = useState<Record<string, string>>({});
  const nodeMap = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);

  useEffect(() => () => {
    if (limitNoticeTimerRef.current !== null) window.clearTimeout(limitNoticeTimerRef.current);
    if (zoomNoticeCheckTimerRef.current !== null) window.clearTimeout(zoomNoticeCheckTimerRef.current);
    if (selectedNodePositionTimerRef.current !== null) window.clearTimeout(selectedNodePositionTimerRef.current);
  }, []);

  // Open on the model (or the middle of an empty canvas) instead of the top-left corner. The saved
  // model lands a microtask after mount, so wait two frames and read the latest nodes then.
  const latestNodesRef = useRef(nodes);
  useEffect(() => { latestNodesRef.current = nodes; }, [nodes]);
  useEffect(() => {
    let second = 0;
    const first = window.requestAnimationFrame(() => {
      second = window.requestAnimationFrame(() => {
        const center = getModelCenter(latestNodesRef.current);
        void setCenter(center.x, center.y, { zoom: getZoom() });
      });
    });
    return () => { window.cancelAnimationFrame(first); window.cancelAnimationFrame(second); };
    // Once per mounted canvas; later centring goes through centerRequest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!centerRequest) return;
    const center = getModelCenter(latestNodesRef.current);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    void setCenter(center.x, center.y, { zoom: getZoom(), duration: reduceMotion ? 0 : 300 });
  }, [centerRequest, getZoom, setCenter]);

  useEffect(() => {
    if (!focusRequest?.nodeIds.length) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    void fitView({ nodes: focusRequest.nodeIds.map((id) => ({ id })), padding: 0.45, maxZoom: 1.25, duration: reduceMotion ? 0 : 300 });
  }, [fitView, focusRequest]);

  useEffect(() => {
    const handleFullscreenChange = () => setIsFullscreen(document.fullscreenElement === canvasRef.current);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  async function toggleFullscreen() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen?.();
      setIsFullscreen(false);
      return;
    }
    if (typeof canvas.requestFullscreen === "function") {
      try {
        await canvas.requestFullscreen();
        setIsFullscreen(true);
        return;
      } catch {
        // Keep the editor usable in embedded previews that do not grant fullscreen.
      }
    }
    setIsFullscreen(true);
  }

  function showLimitNotice(notice: "minZoom" | "maxZoom" | "canvasEdge") {
    setLimitNotice(notice);
    if (limitNoticeTimerRef.current !== null) window.clearTimeout(limitNoticeTimerRef.current);
    limitNoticeTimerRef.current = window.setTimeout(() => {
      limitNoticeTimerRef.current = null;
      setLimitNotice(null);
      setPanBoundarySides([]);
    }, 1400);
  }

  function checkZoomLimitAfterControl() {
    if (zoomNoticeCheckTimerRef.current !== null) window.clearTimeout(zoomNoticeCheckTimerRef.current);
    zoomNoticeCheckTimerRef.current = window.setTimeout(() => {
      zoomNoticeCheckTimerRef.current = null;
      const zoom = getZoom();
      if (zoom <= MIN_ZOOM + 0.002) showLimitNotice("minZoom");
      if (zoom >= MAX_ZOOM - 0.002) showLimitNotice("maxZoom");
    }, 230);
  }

  function handleZoomIn() {
    if (getZoom() >= MAX_ZOOM - 0.002) {
      showLimitNotice("maxZoom");
      return;
    }
    void zoomIn({ duration: 200 });
    checkZoomLimitAfterControl();
  }

  function handleZoomOut() {
    if (getZoom() <= MIN_ZOOM + 0.002) {
      showLimitNotice("minZoom");
      return;
    }
    void zoomOut({ duration: 200 });
    checkZoomLimitAfterControl();
  }

  function handleViewportMove(event: MouseEvent | TouchEvent | null, viewport: { x: number; y: number; zoom: number }) {
    scheduleSelectedNodePositionReport();
    if (!event) return;
    if (event.type === "wheel" && viewport.zoom <= MIN_ZOOM + 0.002) {
      showLimitNotice("minZoom");
      return;
    }
    if (event.type === "wheel" && viewport.zoom >= MAX_ZOOM - 0.002) {
      showLimitNotice("maxZoom");
      return;
    }
    if (event.type === "wheel" || event.type === "click") return;
    const canvasBounds = canvasRef.current?.getBoundingClientRect();
    if (!canvasBounds) return;
    if (event instanceof MouseEvent) {
      const sides = getPanBoundarySides(viewport, canvasBounds, { x: event.movementX, y: event.movementY });
      setPanBoundarySides(sides);
      if (sides.length) showLimitNotice("canvasEdge");
    }
  }

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (!selectedId) {
        setSelectedIds(new Set());
        return;
      }
      setSelectedIds((current) => current.size === 1 && current.has(selectedId) ? current : new Set([selectedId]));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedId]);

  useEffect(() => {
    if (!pendingDragCommitRef.current.size) return;
    const committed = [...pendingDragCommitRef.current.entries()].every(([nodeId, position]) => {
      const node = nodeMap.get(nodeId);
      return node?.x === position.x && node.y === position.y;
    });
    if (!committed) return;
    pendingDragCommitRef.current.clear();
    dragPositionsRef.current.clear();
    setDragPositions(new Map());
  }, [nodeMap, nodes]);

  const handleDraftLabelChange = useCallback((nodeId: string, label: string) => {
    setDraftLabels({ [nodeId]: label });
    onNodeLabelDraftChange?.(nodeId, label);
  }, [onNodeLabelDraftChange]);

  const handleLabelSave = useCallback((nodeId: string, label: string) => {
    setDraftLabels((current) => {
      if (current[nodeId] === undefined) return current;
      const next = { ...current };
      delete next[nodeId];
      return next;
    });
    onNodeLabelSave?.(nodeId, label);
  }, [onNodeLabelSave]);

  const handleEditCancel = useCallback((nodeId: string) => {
    setDraftLabels((current) => {
      if (current[nodeId] === undefined) return current;
      const next = { ...current };
      delete next[nodeId];
      return next;
    });
    onNodeEditCancel?.(nodeId);
  }, [onNodeEditCancel]);

  const flowNodes = useMemo<FlowNode[]>(() => nodes.map((node) => {
    const draftLabel = editingNodeId === node.id ? draftLabels[node.id] : undefined;
    const layoutNode = draftLabel === undefined ? node : { ...node, label: draftLabel };
    const { width, height } = getNodeLayout(layoutNode);
    const center = displayPositions.get(node.id) ?? { x: node.x, y: node.y };
    return {
      id: node.id,
      type: "system",
      position: { x: center.x - width / 2, y: center.y - height / 2 },
      width,
      height,
      measured: { width, height },
      data: { graphNode: node, onSelect, isEditing: editingNodeId === node.id, onEditCancel: handleEditCancel, onLabelSave: handleLabelSave, onDraftLabelChange: handleDraftLabelChange, onContextMenu: onNodeContextMenu, isHighlighted: highlightedNodeIds.includes(node.id), isSimulationActive: simulationNodeIds.includes(node.id), isErrorHighlighted: errorNodeIds.includes(node.id), remoteSelections: Object.values(remoteSelections).filter((selection) => selection.nodeIds.includes(node.id)), ...(node.kind === "shadow" ? { displayLabel: shadowDisplayLabel(node, nodes) } : {}), ...(node.kind === "loop" ? { onLoopResize } : {}) },
      selected: selectedIds.has(node.id),
      draggable: true,
      selectable: true,
    };
  }), [displayPositions, draftLabels, editingNodeId, errorNodeIds, handleDraftLabelChange, handleEditCancel, handleLabelSave, highlightedNodeIds, nodes, onLoopResize, onNodeContextMenu, onSelect, remoteSelections, selectedIds, simulationNodeIds]);

  // Flows joining the same two stocks run in parallel lanes, as in Vensim, instead of sharing one line.
  const lanes = useMemo(() => flowLanes(edges), [edges]);
  // One anchor per flow at the rendered valve/label, not the node-centre midpoint.
  const valveNodes = useMemo<ValveFlowNode[]>(() => edges.filter((edge) => edge.kind === "flow").flatMap((edge) => {
    const source = nodeMap.get(edge.from);
    const target = nodeMap.get(edge.to);
    if (!source || !target) return [];
    const from = displayPositions.get(source.id) ?? { x: source.x, y: source.y };
    const to = displayPositions.get(target.id) ?? { x: target.x, y: target.y };
    const layout = getFlowLayout({ ...source, ...from }, { ...target, ...to }, lanes.get(edge.id));
    // Arrowheads meet the hourglass itself; the label is not a connection target.
    const center = { x: layout.x, y: layout.y };
    const { width, height } = getValveAdornment(layout.valveHorizontal);
    return [{
      id: valveNodeId(edge.id),
      type: "valve",
      position: { x: center.x - width / 2, y: center.y - height / 2 },
      width,
      height,
      measured: { width, height },
      data: { label: edge.label || "Flow", sourceBounds: flowSourceBounds(edge.label || "Flow", layout.valveHorizontal, layout.labelSide), onChoose: (position) => onEdgeSelect?.(edge.id, position) },
      draggable: false,
      selectable: false,
      focusable: false,
      connectable: true,
    }];
  }), [displayPositions, edges, lanes, nodeMap, onEdgeSelect]);
  const canvasNodes = useMemo<CanvasNode[]>(() => [...flowNodes, ...valveNodes], [flowNodes, valveNodes]);
  const valveCenters = useMemo(() => new Map(valveNodes.map((node) => [flowIdFromValve(node.id)!, { x: node.position.x + (node.width ?? 0) / 2, y: node.position.y + (node.height ?? 0) / 2 }])), [valveNodes]);
  const rateCenters = useMemo(() => new Map(valveNodes.map((node) => [flowIdFromValve(node.id)!, { x: node.position.x + (node.width ?? 0) / 2 + node.data.sourceBounds.x, y: node.position.y + (node.height ?? 0) / 2 + node.data.sourceBounds.y }])), [valveNodes]);

  const reportSelectedNodePosition = useCallback(() => {
    if (!onSelectedNodePositionChange) return;
    const selectedFlowNode = flowNodes.find((node) => node.id === selectedId);
    const flowElement = canvasRef.current?.querySelector<HTMLElement>(".react-flow");
    if (!selectedFlowNode) {
      onSelectedNodePositionChange(null);
      return;
    }

    const selectedNodeElement = [...(flowElement?.querySelectorAll<HTMLElement>(".react-flow__node") ?? [])]
      .find((element) => element.dataset.id === selectedFlowNode.id);
    if (!selectedNodeElement) {
      onSelectedNodePositionChange(null);
      return;
    }

    const nodeBounds = selectedNodeElement.getBoundingClientRect();

    onSelectedNodePositionChange({
      x: nodeBounds.left,
      y: nodeBounds.top,
      width: nodeBounds.width,
      height: nodeBounds.height,
    });
  }, [flowNodes, onSelectedNodePositionChange, selectedId]);

  const scheduleSelectedNodePositionReport = useCallback(() => {
    if (!onSelectedNodePositionChange) return;
    reportSelectedNodePosition();
    if (selectedNodePositionTimerRef.current !== null) window.clearTimeout(selectedNodePositionTimerRef.current);
    selectedNodePositionTimerRef.current = window.setTimeout(() => {
      selectedNodePositionTimerRef.current = null;
      reportSelectedNodePosition();
    }, 0);
  }, [onSelectedNodePositionChange, reportSelectedNodePosition]);

  useEffect(() => {
    scheduleSelectedNodePositionReport();
  }, [scheduleSelectedNodePositionReport]);

  const flowEdgeIds = useMemo(() => new Set(edges.filter((edge) => edge.kind === "flow").map((edge) => edge.id)), [edges]);
  const flowEdges = useMemo<FlowEdge[]>(() => edges.map((edge) => {
    const selected = selectedEdgeIds.has(edge.id);
    const remoteSelection = Object.values(remoteSelections).filter((selection) => selection.edgeIds.includes(edge.id));
    const highlighted = highlightedEdgeIds.includes(edge.id);
    const simulationActive = simulationEdgeIds.includes(edge.id);
    const errorHighlighted = errorEdgeIds.includes(edge.id);
    const stroke = errorHighlighted ? "#b42318" : selected || highlighted || simulationActive ? "#111111" : remoteSelection[0]?.color ?? (edge.kind === "flow" ? "#8a8a8a" : "#666666");
    const showPolarity = edge.kind !== "flow" && !isPhysicalFlowConnection(nodeMap.get(edge.from), nodeMap.get(edge.to));
    const displayLabel = edge.kind === "flow" ? edge.label ?? "Flow" : showPolarity ? edge.polarity ?? "" : "";
    const visibleLabel = errorHighlighted ? `${displayLabel || "Arrow"} · Error` : displayLabel;
    // Pipes and arrows leave and enter on the sides that face each other, so a straight line joins them directly.
    const handles = flowHandles(displayPositions.get(edge.from) ? { ...nodeMap.get(edge.from)!, ...displayPositions.get(edge.from) } : nodeMap.get(edge.from), displayPositions.get(edge.to) ? { ...nodeMap.get(edge.to)!, ...displayPositions.get(edge.to) } : nodeMap.get(edge.to));
    const intoFlow = edge.kind !== "flow" && flowEdgeIds.has(edge.to);
    const fromFlow = edge.kind !== "flow" && flowEdgeIds.has(edge.from);
    // An arrow into a flow re-routes as the node and the valve move relative to each other, like a pipe does.
    const valve = intoFlow ? valveCenters.get(edge.to) : undefined;
    const arrowHandles = intoFlow || fromFlow ? flowHandles(fromFlow ? rateCenters.get(edge.from) : displayPositions.get(edge.from) ?? nodeMap.get(edge.from), intoFlow ? valve : displayPositions.get(edge.to) ?? nodeMap.get(edge.to)) : {};
    const remoteCurve = Object.values(remoteEdgePreviews).filter((preview) => preview.edgeId === edge.id).sort((a, b) => b.updatedAt - a.updatedAt)[0]?.curve;
    return {
      id: edge.id,
      source: fromFlow ? valveNodeId(edge.from) : edge.from,
      target: intoFlow ? valveNodeId(edge.to) : edge.to,
      ...handles,
      ...arrowHandles,
      // A pipe is the primary element where it crosses a causal arrow, so it takes the click.
      ...(edge.kind === "flow" ? { zIndex: 1 } : {}),
      // Flows use the pipe-and-valve renderer; every other arrow is a straight line with a bendable midpoint.
      type: edge.kind === "flow" ? "flow" : "causal",
      data: { isEditing: editingFlowId === edge.id, name: edge.label ?? "Flow", onRename: finishFlowRename, onStartRename: startFlowRename, ...(edge.kind === "flow" && nodeMap.has(edge.from) && nodeMap.has(edge.to) ? { layout: getFlowLayout({ ...nodeMap.get(edge.from)!, ...displayPositions.get(edge.from) }, { ...nodeMap.get(edge.to)!, ...displayPositions.get(edge.to) }, lanes.get(edge.id)) } : {}), polarity: showPolarity || edge.kind === "flow" ? edge.polarity : undefined, kind: edge.kind, connectionStyle: edge.connectionStyle, curve: remoteCurve ?? edge.curve, onCurveChange: onEdgeCurveChange, onCurvePreview: onEdgeCurvePreview, label: visibleLabel, stroke, strokeWidth: errorHighlighted ? 3.2 : simulationActive ? 3 : selected ? 2.8 : highlighted ? 2.9 : remoteSelection.length ? 2.8 : 2, errorHighlighted, remoteSelectionColor: remoteSelection[0]?.color },
      className: [edge.kind === "flow" ? "is-flow-edge" : "", remoteSelection.length ? "is-remote-selected" : "", displayPositions.has(edge.from) || displayPositions.has(edge.to) ? "is-dragging" : "", highlightedEdgeIds.includes(edge.id) ? "is-ai-highlighted" : "", simulationActive ? "is-simulation-active" : "", errorHighlighted ? "is-error-highlighted" : ""].filter(Boolean).join(" ") || undefined,
      selected,
      // Keep arrowheads the same size when selection thickens the line.
      markerEnd: edge.kind === "flow" ? undefined : { type: MarkerType.ArrowClosed, color: stroke, width: 22, height: 22, markerUnits: "userSpaceOnUse", strokeWidth: 1 },
      style: { stroke, strokeWidth: errorHighlighted ? 3.2 : simulationActive ? 3 : edge.kind === "flow" ? (selected ? 2.8 : highlighted ? 2.9 : remoteSelection.length ? 2.8 : 2) : selected ? 2.2 : highlighted ? 2.4 : remoteSelection.length ? 2.6 : 1.6, strokeDasharray: errorHighlighted ? "7 4" : remoteSelection.length ? "7 3" : undefined },
    };
  // Recreate the edge descriptors while nodes are being dragged so React Flow
  // recalculates every connected path for a multi-node drag frame.
  }), [editingFlowId, finishFlowRename, startFlowRename, displayPositions, edges, errorEdgeIds, flowEdgeIds, highlightedEdgeIds, lanes, nodeMap, onEdgeCurveChange, onEdgeCurvePreview, remoteEdgePreviews, remoteSelections, selectedEdgeIds, simulationEdgeIds, valveCenters, rateCenters]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setSelectedEdgeIds(new Set(selectedEdgeId ? [selectedEdgeId] : [])));
    return () => window.cancelAnimationFrame(frame);
  }, [selectedEdgeId]);

  const handleEdgesChange: OnEdgesChange<FlowEdge> = (changes) => {
    const next = new Set(selectedEdgeIds);
    for (const change of changes) {
      if (change.type === "select") {
        if (change.selected) next.add(change.id);
        else next.delete(change.id);
      } else if (change.type === "remove") next.delete(change.id);
    }
    if ([...next].some((id) => !selectedEdgeIds.has(id)) || [...selectedEdgeIds].some((id) => !next.has(id))) {
      setSelectedEdgeIds(next);
      onSelectionChange?.({ nodeIds: [...selectedIds], edgeIds: [...next] });
    }
  };

  function getCenter(flowNode: CanvasNode) {
    const graphNode = nodeMap.get(flowNode.id);
    if (!graphNode) return { x: flowNode.position.x, y: flowNode.position.y };
    const { width, height } = getNodeLayout(graphNode);
    return { x: flowNode.position.x + width / 2, y: flowNode.position.y + height / 2 };
  }

  function updateDragPreview(flowNode: CanvasNode, dragging: boolean) {
    if (!dragging) {
      setDragPreview(null);
      return;
    }
    const center = getCenter(flowNode);
    const graphNode = nodeMap.get(flowNode.id);
    const { width, height } = graphNode ? getNodeLayout(graphNode) : { width: 0, height: 0 };
    const position = snapCanvasPoint(center, { width, height });
    setDragPreview({ nodeId: flowNode.id, ...position });
  }

  const handleNodesChange: OnNodesChange<CanvasNode> = (changes: NodeChange<CanvasNode>[]) => {
    const completedMoves = new Map<string, { x: number; y: number }>();
    let positionsChanged = false;
    let selectionChanged = false;
    const nextSelection = new Set(selectedIds);
    let nextPreview = dragPreview;
    for (const change of changes) {
      if (change.type === "select") {
        if (change.selected !== nextSelection.has(change.id)) selectionChanged = true;
        if (change.selected) nextSelection.add(change.id);
        else nextSelection.delete(change.id);
        continue;
      }
      if (change.type === "remove") {
        if (nextSelection.delete(change.id)) selectionChanged = true;
        continue;
      }
      if (change.type !== "position" || !change.position || !Number.isFinite(change.position.x) || !Number.isFinite(change.position.y)) continue;
      if (!change.dragging && pendingDragCommitRef.current.has(change.id)) continue;
      const graphNode = nodeMap.get(change.id);
      if (!graphNode) continue;
      const { width, height } = getNodeLayout(graphNode);
      const position = snapCanvasPoint({ x: change.position.x + width / 2, y: change.position.y + height / 2 }, { width, height });
      if (change.dragging) {
        dragSessionActiveRef.current = true;
        pendingDragCommitRef.current.delete(change.id);
        const previous = dragPositionsRef.current.get(change.id);
        if (previous?.x !== position.x || previous?.y !== position.y) {
          dragPositionsRef.current.set(change.id, position);
          positionsChanged = true;
        }
        nextPreview = { nodeId: change.id, ...position };
      } else {
        if (dragPositionsRef.current.delete(change.id)) positionsChanged = true;
        nextPreview = null;
        if (!dragSessionActiveRef.current) completedMoves.set(change.id, position);
      }
    }
    // One copy per React Flow batch, not one copy per selected node.
    if (selectionChanged) { setSelectedIds(nextSelection); onSelectionChange?.({ nodeIds: [...nextSelection], edgeIds: [...selectedEdgeIds] }); }
    if (positionsChanged) {
      setDragPositions(new Map(dragPositionsRef.current));
      if (dragSessionActiveRef.current && dragPositionsRef.current.size) onNodeMovePreview?.([...dragPositionsRef.current.entries()].map(([nodeId, position]) => ({ nodeId, position })));
    }
    if (nextPreview?.nodeId !== dragPreview?.nodeId || nextPreview?.x !== dragPreview?.x || nextPreview?.y !== dragPreview?.y) setDragPreview(nextPreview);
    if (changes.some((change) => change.type === "position")) scheduleSelectedNodePositionReport();
    if (completedMoves.size) onNodesMove?.([...completedMoves.entries()].map(([nodeId, position]) => ({ nodeId, position })));
  };

  const handleNodeDragStart: OnNodeDrag<CanvasNode> = (_event, flowNode) => {
    dragSessionActiveRef.current = true;
    pendingDragCommitRef.current.clear();
    dragPositionsRef.current.clear();
    setDragPositions(new Map());
    updateDragPreview(flowNode, true);
  };

  const handleNodeDragStop: OnNodeDrag<CanvasNode> = (_event, flowNode, draggedFlowNodes) => {
    updateDragPreview(flowNode, false);

    // React Flow gives us the complete, final group in the drag-stop callback.
    // Use that as the source of truth instead of waiting for individual
    // position changes to settle. Waiting for those changes can leave one
    // selected node behind when a multi-drag is rendered as a controlled flow.
    const finalNodes = draggedFlowNodes.length ? draggedFlowNodes : [flowNode];
    const movesById = new Map<string, { x: number; y: number }>();
    for (const draggedNode of finalNodes) {
      const graphNode = nodeMap.get(draggedNode.id);
      if (!graphNode) continue;
      if (!Number.isFinite(draggedNode.position.x) || !Number.isFinite(draggedNode.position.y)) continue;
      const { width, height } = getNodeLayout(graphNode);
      movesById.set(draggedNode.id, snapCanvasPoint({
        x: draggedNode.position.x + width / 2,
        y: draggedNode.position.y + height / 2,
      }, { width, height }));
    }

    pendingDragCommitRef.current = new Map(movesById);
    dragPositionsRef.current = new Map(movesById);
    dragSessionActiveRef.current = false;
    setDragPositions(new Map(movesById));
    scheduleSelectedNodePositionReport();
    const moves = [...movesById.entries()].map(([nodeId, position]) => ({ nodeId, position }));
    if (moves.length) {
      onNodeMovePreview?.(moves);
      onNodesMove?.(moves);
    }
  };

  function handlePaneClick(event: ReactMouseEvent) {
    onCanvasClick?.(screenToFlowPosition({ x: event.clientX, y: event.clientY }));
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch") return;
    onCursorMove?.(screenToFlowPosition({ x: event.clientX, y: event.clientY }));
  }

  function handlePointerLeave() {
    onCursorMove?.(null);
  }

  function handleEdgeClick(event: ReactMouseEvent, edge: FlowEdge) {
    event.stopPropagation();
    const position = { x: event.clientX, y: event.clientY };
    if (edgeClickTimer.current) clearTimeout(edgeClickTimer.current);
    if (edge.type === "flow") edgeClickTimer.current = setTimeout(() => onEdgeSelect?.(edge.id, position), 280);
    else onEdgeSelect?.(edge.id, position);
  }

  function handleEdgeContextMenu(event: ReactMouseEvent, edge: FlowEdge) {
    event.preventDefault();
    event.stopPropagation();
    onEdgeContextMenu?.(edge.id, { x: event.clientX, y: event.clientY });
  }

  const dragBoundarySides = useMemo<CanvasBoundarySide[]>(() => {
    const sides = new Set<CanvasBoundarySide>();
    const activePositions = dragPositions.size ? [...dragPositions.entries()] : dragPreview ? [[dragPreview.nodeId, { x: dragPreview.x, y: dragPreview.y }] as const] : [];
    for (const [nodeId, position] of activePositions) {
      const node = nodeMap.get(nodeId);
      if (!node) continue;
      for (const side of getCanvasBoundarySides(position, getNodeLayout(node))) sides.add(side);
    }
    return [...sides];
  }, [dragPositions, dragPreview, nodeMap]);
  const dragBoundaryHit = dragBoundarySides.length > 0;
  const boundaryMessage = dragBoundarySides.length ? `${dragBoundarySides.map((side) => `${side[0].toUpperCase()}${side.slice(1)}`).join(" + ")} edge reached` : null;

  return (
    <div ref={canvasRef} className={`studio-canvas ${isFullscreen ? "is-fullscreen" : ""}`} aria-label="Model canvas" onPointerMoveCapture={handlePointerMove} onPointerLeave={handlePointerLeave} onWheelCapture={event => {
      if (event.ctrlKey || event.metaKey || (event.target instanceof Element && event.target.closest(".nowheel, input, textarea, [contenteditable=true]"))) return;
      const bounds = canvasRef.current?.getBoundingClientRect();
      if (!bounds) return;
      const factor = event.deltaMode === 1 ? 20 : 1;
      const sides = getPanBoundarySides(getViewport(), bounds, { x: -event.deltaX * factor * .5, y: -event.deltaY * factor * .5 });
      setPanBoundarySides(sides);
      if (sides.length) showLimitNotice("canvasEdge");
    }}>
      {panBoundarySides.length ? <div className="canvas-pan-boundary" aria-hidden="true">{panBoundarySides.map(side => <span key={side} className={`canvas-pan-boundary--${side}`} />)}</div> : null}
      <ReactFlow
        nodes={canvasNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={handleNodesChange}
        onEdgesChange={handleEdgesChange}
        onNodeDragStart={handleNodeDragStart}
        onNodeDragStop={handleNodeDragStop}
        onNodeDoubleClick={(_event, node) => onNodeDoubleClick?.(node.id)}
        onConnect={onConnect}
        onEdgeClick={handleEdgeClick}
        onEdgeDoubleClick={(event, edge) => { if (edge.type === "flow") { event.stopPropagation(); startFlowRename(edge.id); } }}
        onEdgeContextMenu={handleEdgeContextMenu}
        onDelete={({ nodes: deletedNodes, edges: deletedEdges }) => onDelete?.(deletedNodes.map((node) => node.id), deletedEdges.map((edge) => edge.id))}
        onPaneClick={handlePaneClick}
        onMove={handleViewportMove}
        // Edges are directional: only start from a source handle and finish at
        // a target handle. Loose mode lets React Flow normalize a target-first
        // drag by swapping the endpoints, which can reverse the requested link.
        connectionMode={ConnectionMode.Strict}
        connectionLineType={ConnectionLineType.SmoothStep}
        connectionLineStyle={{ stroke: "#111111", strokeWidth: 1.5 }}
        isValidConnection={(connection) => {
          const source = connection.source ? (flowIdFromValve(connection.source) ?? connection.source) : "";
          const target = connection.target ? (flowIdFromValve(connection.target) ?? connection.target) : "";
          return Boolean(source && target && source !== target
            && !(flowEdgeIds.has(source) && nodeMap.get(target)?.kind === "cloud")
            && !(flowEdgeIds.has(target) && nodeMap.get(source)?.kind === "cloud")
            && nodeMap.get(target)?.kind !== "shadow"
            && !edges.some((edge) => edge.from === source && edge.to === target));
        }}
        snapToGrid
        snapGrid={[GRID_SIZE, GRID_SIZE]}
        selectionOnDrag
        selectionKeyCode="Shift"
        selectionMode={SelectionMode.Partial}
        deleteKeyCode={["Backspace", "Delete"]}
        panActivationKeyCode="Space"
        panOnDrag={[1]}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        defaultViewport={{ x: 0, y: 0, zoom: 1 }}
        translateExtent={[[0, 0], [CANVAS_WIDTH, CANVAS_HEIGHT]]}
        panOnScroll
        zoomOnScroll={false}
        zoomActivationKeyCode={["Meta", "Control"]}
        zoomOnPinch
        zoomOnDoubleClick={false}
        proOptions={{ hideAttribution: true }}
        nodesDraggable
        nodesConnectable
        elementsSelectable
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.8} color="#b6b6b6" />
        {limitNotice || dragBoundaryHit ? <div className="canvas-limit-notice" role="status">{boundaryMessage ?? (limitNotice === "canvasEdge" ? "Canvas edge reached" : limitNotice === "minZoom" ? "Minimum zoom reached" : "Maximum zoom reached")}</div> : null}
        <Controls position="bottom-left" showZoom={false} showFitView={false} showInteractive={false} aria-label="Canvas controls">
          <ControlButton onClick={handleZoomIn} title="Zoom in" aria-label="Zoom in"><Plus aria-hidden="true" size={15} strokeWidth={1.7} /></ControlButton>
          <ControlButton onClick={handleZoomOut} title="Zoom out" aria-label="Zoom out"><Minus aria-hidden="true" size={15} strokeWidth={1.7} /></ControlButton>
          <ControlButton onClick={() => fitView({ padding: 0.3, duration: 300 })} title="Center map" aria-label="Center map"><Focus aria-hidden="true" size={14} strokeWidth={1.65} /></ControlButton>
          <ControlButton onClick={toggleFullscreen} title={isFullscreen ? "Exit fullscreen" : "Fullscreen"} aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}>
            {isFullscreen ? <Minimize2 aria-hidden="true" size={14} strokeWidth={1.65} /> : <Maximize2 aria-hidden="true" size={14} strokeWidth={1.65} />}
          </ControlButton>
        </Controls>
        <CanvasMiniMap nodes={nodes} edges={edges} />
        <ViewportPortal>
          {dragBoundaryHit ? <CanvasBoundary sides={dragBoundarySides} /> : null}
          {dragPreview ? <DragPreview nodes={nodes} nodeId={dragPreview.nodeId} position={{ x: dragPreview.x, y: dragPreview.y }} /> : null}
          {dragPreview ? <DragMeasurements nodes={nodes} nodeId={dragPreview.nodeId} position={{ x: dragPreview.x, y: dragPreview.y }} /> : null}
          {synthesim && !dragPositions.size ? <SynthesimOverlay nodes={nodes} edges={edges} valveCenters={valveCenters} synthesim={synthesim} /> : null}
        </ViewportPortal>
      </ReactFlow>
      <div className="remote-cursor-overlay" aria-hidden="true">
        {Object.entries(cursors).map(([id, cursor]) => {
          const rawPosition = cursorCanvasPosition(cursor, viewport);
          const position = visibleCursorPosition(rawPosition, canvasSize.width, canvasSize.height);
          const dockRight = position.x > canvasSize.width - 164;
          const dockBottom = position.y > canvasSize.height - 52;
          return <div className={`remote-cursor ${position.isOffscreen ? "is-offscreen" : ""}`} key={id} style={{ left: position.x, top: position.y }}>
            <svg className="remote-cursor-arrow" viewBox="0 0 24 32" aria-hidden="true">
              <path d="M2.5 2.5v26l7.1-6.7 5.4 9.2 3.2-1.9-5.3-9.1h8.6L2.5 2.5Z" fill={cursor.color} style={{ stroke: getPresenceTextColor(cursor.color) }} />
            </svg>
            <span className={`remote-cursor-name ${dockRight ? "is-docked-right" : ""} ${dockBottom ? "is-docked-bottom" : ""}`} style={{ backgroundColor: cursor.color, color: getPresenceTextColor(cursor.color) }}>{position.isOffscreen ? `${cursor.label} · outside view` : cursor.label}</span>
          </div>;
        })}
      </div>
    </div>
  );
}

function CanvasBoundary({ sides }: { sides: CanvasBoundarySide[] }) {
  return (
    <div
      className="studio-canvas-boundary is-hit"
      style={{ left: 0, top: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT }}
      aria-hidden="true"
    >
      {sides.map((side) => <span className={`studio-canvas-boundary-edge studio-canvas-boundary-edge--${side}`} key={side} />)}
      <span className="studio-canvas-boundary-label">{sides.map((side) => `${side[0].toUpperCase()}${side.slice(1)}`).join(" + ")} edge</span>
    </div>
  );
}

function DragPreview({ nodes, nodeId, position }: { nodes: GraphNode[]; nodeId: string; position: { x: number; y: number } }) {
  const node = nodes.find((item) => item.id === nodeId);
  if (!node) return null;
  const { width, height } = getNodeLayout(node);

  return (
    <div className={`graph-node-drag-preview graph-node-drag-preview--${node.kind}`} style={{ left: position.x - width / 2, top: position.y - height / 2, width, height }}>
      <span>Drop to move</span>
    </div>
  );
}

function DragMeasurements({ nodes, nodeId, position }: { nodes: GraphNode[]; nodeId: string; position: { x: number; y: number } }) {
  const node = nodes.find((item) => item.id === nodeId);
  if (!node) return null;

  const movingRect = getNodeRect(node, position);
  const staticRects = nodes
    .filter((item) => item.id !== nodeId)
    .map((item) => getNodeRect(item, { x: item.x, y: item.y }));
  if (!staticRects.length) return null;

  const alignmentGroups: AlignmentGuide[] = [];
  const alignmentAnchors: Array<AlignmentGuide["anchor"]> = ["left", "center", "right"];
  const xValue = (rect: NodeRect, anchor: AlignmentGuide["anchor"]) => anchor === "left" ? rect.left : anchor === "right" ? rect.right : rect.centerX;
  const yValue = (rect: NodeRect, anchor: AlignmentGuide["anchor"]) => anchor === "left" ? rect.top : anchor === "right" ? rect.bottom : rect.centerY;

  for (const anchor of alignmentAnchors) {
    const movingValue = xValue(movingRect, anchor);
    const matches = staticRects.filter((rect) => Math.abs(xValue(rect, anchor) - movingValue) <= ALIGNMENT_TOLERANCE);
    if (matches.length) {
      const value = matches.reduce((sum, rect) => sum + xValue(rect, anchor), movingValue) / (matches.length + 1);
      alignmentGroups.push({
        axis: "x",
        anchor,
        value,
        start: Math.min(movingRect.top, ...matches.map((rect) => rect.top)) - 28,
        end: Math.max(movingRect.bottom, ...matches.map((rect) => rect.bottom)) + 28,
        matches,
      });
    }
  }

  for (const anchor of alignmentAnchors) {
    const movingValue = yValue(movingRect, anchor);
    const matches = staticRects.filter((rect) => Math.abs(yValue(rect, anchor) - movingValue) <= ALIGNMENT_TOLERANCE);
    if (matches.length) {
      const value = matches.reduce((sum, rect) => sum + yValue(rect, anchor), movingValue) / (matches.length + 1);
      alignmentGroups.push({
        axis: "y",
        anchor,
        value,
        start: Math.min(movingRect.left, ...matches.map((rect) => rect.left)) - 28,
        end: Math.max(movingRect.right, ...matches.map((rect) => rect.right)) + 28,
        matches,
      });
    }
  }

  const bestGuideForAxis = (axis: AlignmentGuide["axis"]) => alignmentGroups
    .filter((guide) => guide.axis === axis)
    .sort((left, right) => right.matches.length - left.matches.length || (left.anchor === "center" ? -1 : right.anchor === "center" ? 1 : 0) || Math.abs(left.value - (axis === "x" ? movingRect.centerX : movingRect.centerY)) - Math.abs(right.value - (axis === "x" ? movingRect.centerX : movingRect.centerY)))[0];
  const alignmentGuides = [bestGuideForAxis("x"), bestGuideForAxis("y")].filter((guide): guide is AlignmentGuide => Boolean(guide));

  const horizontalNeighbors = staticRects.filter((rect) => intervalOverlap(movingRect.top, movingRect.bottom, rect.top, rect.bottom) > 12);
  const verticalNeighbors = staticRects.filter((rect) => intervalOverlap(movingRect.left, movingRect.right, rect.left, rect.right) > 12);
  const leftNeighbor = horizontalNeighbors
    .map((rect) => ({ rect, gap: movingRect.left - rect.right }))
    .filter((item) => item.gap >= MEASUREMENT_MIN_GAP)
    .sort((left, right) => left.gap - right.gap)[0];
  const rightNeighbor = horizontalNeighbors
    .map((rect) => ({ rect, gap: rect.left - movingRect.right }))
    .filter((item) => item.gap >= MEASUREMENT_MIN_GAP)
    .sort((left, right) => left.gap - right.gap)[0];
  const topNeighbor = verticalNeighbors
    .map((rect) => ({ rect, gap: movingRect.top - rect.bottom }))
    .filter((item) => item.gap >= MEASUREMENT_MIN_GAP)
    .sort((left, right) => left.gap - right.gap)[0];
  const bottomNeighbor = verticalNeighbors
    .map((rect) => ({ rect, gap: rect.top - movingRect.bottom }))
    .filter((item) => item.gap >= MEASUREMENT_MIN_GAP)
    .sort((left, right) => left.gap - right.gap)[0];

  const gapMeasurements: GapMeasurement[] = [];
  const addHorizontalMeasurement = (item: { rect: NodeRect; gap: number } | undefined, side: "left" | "right") => {
    if (!item) return;
    const overlapStart = Math.max(movingRect.top, item.rect.top);
    const overlapEnd = Math.min(movingRect.bottom, item.rect.bottom);
    const lineY = (overlapStart + overlapEnd) / 2;
    const start = side === "left" ? item.rect.right : movingRect.right;
    const end = side === "left" ? movingRect.left : item.rect.left;
    gapMeasurements.push({ orientation: "horizontal", start, end, cross: lineY, labelX: (start + end) / 2, labelY: lineY - 8, textAnchor: "middle" });
  };
  const addVerticalMeasurement = (item: { rect: NodeRect; gap: number } | undefined, side: "top" | "bottom") => {
    if (!item) return;
    const overlapStart = Math.max(movingRect.left, item.rect.left);
    const overlapEnd = Math.min(movingRect.right, item.rect.right);
    const lineX = (overlapStart + overlapEnd) / 2;
    const start = side === "top" ? item.rect.bottom : movingRect.bottom;
    const end = side === "top" ? movingRect.top : item.rect.top;
    gapMeasurements.push({ orientation: "vertical", start, end, cross: lineX, labelX: lineX + 8, labelY: (start + end) / 2, textAnchor: "start" });
  };
  addHorizontalMeasurement(leftNeighbor, "left");
  addHorizontalMeasurement(rightNeighbor, "right");
  addVerticalMeasurement(topNeighbor, "top");
  addVerticalMeasurement(bottomNeighbor, "bottom");

  return (
    <svg className="graph-drag-measurements" width="1" height="1" aria-hidden="true">
      {alignmentGuides.map((guide) => guide.axis === "x" ? (
        <g key={`align-x-${guide.anchor}`}>
          <line className="graph-align-line" x1={guide.value} y1={guide.start} x2={guide.value} y2={guide.end} />
          <text className="graph-align-value" x={guide.value + 8} y={guide.start + 12} textAnchor="start">{guide.matches.length > 1 ? `Aligned · ${guide.matches.length + 1} nodes` : `Align ${guide.anchor}`}</text>
        </g>
      ) : (
        <g key={`align-y-${guide.anchor}`}>
          <line className="graph-align-line" x1={guide.start} y1={guide.value} x2={guide.end} y2={guide.value} />
          <text className="graph-align-value" x={guide.start + 8} y={guide.value - 8} textAnchor="start">{guide.matches.length > 1 ? `Aligned · ${guide.matches.length + 1} nodes` : `Align ${guide.anchor}`}</text>
        </g>
      ))}
      {gapMeasurements.map((measurement, index) => measurement.orientation === "horizontal" ? (
        <g key={`gap-horizontal-${index}`}>
          <line className="graph-measure-line" x1={measurement.start} y1={measurement.cross} x2={measurement.end} y2={measurement.cross} />
          <text className="graph-measure-value" x={measurement.labelX} y={measurement.labelY} textAnchor={measurement.textAnchor}>{Math.round(Math.abs(measurement.end - measurement.start))} px</text>
        </g>
      ) : (
        <g key={`gap-vertical-${index}`}>
          <line className="graph-measure-line" x1={measurement.cross} y1={measurement.start} x2={measurement.cross} y2={measurement.end} />
          <text className="graph-measure-value" x={measurement.labelX} y={measurement.labelY} textAnchor={measurement.textAnchor}>{Math.round(Math.abs(measurement.end - measurement.start))} px</text>
        </g>
      ))}
    </svg>
  );
}
