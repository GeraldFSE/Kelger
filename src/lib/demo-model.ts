export type GraphNodeKind = "variable" | "stock" | "flow" | "cloud" | "loop";

export type GraphNode = {
  id: string;
  label: string;
  kind: GraphNodeKind;
  x: number;
  y: number;
  detail: string;
  value?: string;
  /** Starting level for a stock in a stock-and-flow simulation. */
  initialValue?: number;
  /** Vensim-style rate expression for a flow, evaluated at each time step. */
  equation?: string;
};

export type GraphConnectionStyle = "smoothstep" | "bezier" | "straight";

export type GraphEdge = {
  id: string;
  from: string;
  to: string;
  polarity?: "+" | "-";
  label?: string;
  connectionStyle?: GraphConnectionStyle;
};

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
