export type GraphNodeKind = "variable" | "stock" | "flow" | "cloud" | "loop" | "shadow";

export type GraphNode = {
  id: string;
  label: string;
  kind: GraphNodeKind;
  x: number;
  y: number;
  detail: string;
  /** Optional model unit, such as people, dollars, or people/day. */
  units?: string;
  value?: string;
  /** Starting level for a stock in a stock-and-flow simulation. */
  initialValue?: number;
  /** Vensim-style rate expression for a flow, evaluated at each time step. */
  equation?: string;
  /**
   * Shadow (hidden) variable, Vensim's `<Name>`: the id of the stock or
   * variable it shows, or `SHADOW_TIME_ID` for the builtin Time. A shadow has
   * no equation; arrows leaving it count as arrows from the original.
   */
  shadowOf?: string;
  /** Loop marker only: which way Vensim's circular arrow turns (absent means clockwise). */
  loopDirection?: "clockwise" | "counterclockwise";
  /** Loop marker only: the circle's diameter in canvas px, set by dragging its resize dot. */
  loopSize?: number;
};

export type GraphConnectionStyle = "smoothstep" | "bezier" | "straight";
export type GraphEdgeKind = "causal" | "flow";

export type GraphEdge = {
  id: string;
  from: string;
  to: string;
  /** A flow edge is the visible rate connection between stocks and clouds. */
  kind?: GraphEdgeKind;
  polarity?: "+" | "-";
  label?: string;
  units?: string;
  equation?: string;
  /** Legacy connector style; causal arrows are straight lines bent by `curve` and pipes always run straight. */
  connectionStyle?: GraphConnectionStyle;
  /** Causal arrow curvature: signed perpendicular offset of its midpoint in canvas px (0 or absent = straight). */
  curve?: number;
};

/** Curvature is clamped so a dragged arrow cannot leave the canvas. */
export const MAX_ARROW_CURVE = 400;

/** A causal arrow may end on a flow's valve (Vensim's information link into a rate); `to` is then the flow edge's id. */
export function isArrowIntoFlow(edge: GraphEdge, edges: GraphEdge[]) {
  return edge.kind !== "flow" && edges.some((candidate) => candidate.id === edge.to && candidate.kind === "flow");
}

/** The stocks a flow edge changes, for loop detection through a rate. */
export function flowStockIds(flow: GraphEdge, nodes: GraphNode[]) {
  return [flow.from, flow.to].filter((id) => nodes.find((node) => node.id === id)?.kind === "stock");
}

export function isFlowConnectionEndpoint(node: GraphNode | undefined) {
  return node?.kind === "stock" || node?.kind === "cloud";
}

/** Flow-tool endpoints must include at least one stock; cloud-to-cloud is not a stock-flow connection. */
export function canCreateFlowConnection(from: GraphNode | undefined, to: GraphNode | undefined) {
  return Boolean(from && to && from.id !== to.id && isFlowConnectionEndpoint(from) && isFlowConnectionEndpoint(to)
    && (from.kind === "stock" || to.kind === "stock"));
}

/** A legacy flow-node connection is structural, so direction—not polarity—drives SFD behavior. */
export function isPhysicalFlowConnection(from: GraphNode | undefined, to: GraphNode | undefined) {
  if (!from || !to) return false;
  return (from.kind === "flow" && (to.kind === "stock" || to.kind === "cloud"))
    || (to.kind === "flow" && (from.kind === "stock" || from.kind === "cloud"));
}

export const demoNodes: GraphNode[] = [
  {
    id: "demand",
    label: "Demand",
    kind: "variable",
    x: 152,
    y: 172,
    detail: "How strongly people want the service.",
  },
  {
    id: "adoption",
    label: "Adoption",
    kind: "variable",
    x: 406,
    y: 132,
    detail: "New users who join during the period.",
  },
  {
    id: "users",
    label: "Active users",
    kind: "stock",
    x: 686,
    y: 190,
    detail: "Users currently active in the system.",
    value: "1,240",
  },
  {
    id: "support",
    label: "Support capacity",
    kind: "variable",
    x: 412,
    y: 394,
    detail: "People and time available to support users.",
  },
  {
    id: "churn",
    label: "Churn",
    kind: "flow",
    x: 686,
    y: 432,
    detail: "Users leaving during the period.",
  },
];

export const demoEdges: GraphEdge[] = [
  { id: "demand-adoption", from: "demand", to: "adoption", polarity: "+", connectionStyle: "smoothstep" },
  { id: "adoption-users", from: "adoption", to: "users", polarity: "+", connectionStyle: "smoothstep" },
  { id: "users-support", from: "users", to: "support", polarity: "+", connectionStyle: "smoothstep" },
  { id: "support-churn", from: "support", to: "churn", polarity: "-", connectionStyle: "smoothstep" },
  { id: "churn-users", from: "churn", to: "users", polarity: "-", connectionStyle: "smoothstep" },
];

export function getGraphNode(id: string) {
  return demoNodes.find((node) => node.id === id);
}
