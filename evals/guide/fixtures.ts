import type { GraphEdge, GraphNode } from "@/lib/demo-model";

/**
 * Fixed learner models for the guide evaluation. Each one is a snapshot of a
 * plausible moment in the inventory task, from an empty stock to a complete
 * stock-and-flow model. They are typed graph data, not prose, so the same
 * JSON reaches the guide on every run.
 */

export type Fixture = { nodes: GraphNode[]; edges: GraphEdge[] };
export type FixtureId = keyof typeof FIXTURES;

function node(id: string, label: string, kind: GraphNode["kind"], extra: Partial<GraphNode> = {}): GraphNode {
  return { id, label, kind, x: 0, y: 0, detail: "", ...extra };
}

function causal(from: string, to: string, polarity?: GraphEdge["polarity"]): GraphEdge {
  return { id: `${from}-${to}`, from, to, ...(polarity ? { polarity } : {}) };
}

function flow(id: string, from: string, to: string, label: string, equation: string): GraphEdge {
  return { id, from, to, kind: "flow", label, equation };
}

// --- Causal loop diagrams (no stocks yet) ---

const demand = node("demand", "Demand", "variable");
const orders = node("orders", "Orders", "variable");
const inventoryVar = node("inventory", "Inventory", "variable");
const delayVar = node("delay", "Delivery delay", "variable");

// --- Stock-and-flow diagrams ---

const inventoryStock = node("inventory", "Inventory", "stock", { initialValue: 100, value: "100", units: "units" });
const supplier = node("supplier", "Supplier", "cloud");
const customers = node("customers", "Customers", "cloud");
const orderRate = node("order_rate", "Order rate", "variable", { value: "10", equation: "10", units: "units/day" });
const deliveryDelay = node("delivery_delay", "Delivery delay", "variable", { value: "2", equation: "2", units: "days" });

const sfdOpenLoop: Fixture = {
  nodes: [inventoryStock, supplier, customers, orderRate],
  edges: [
    flow("deliveries", "supplier", "inventory", "Deliveries", "Order_rate"),
    flow("sales", "inventory", "customers", "Sales", "10"),
    causal("order_rate", "inventory", "+"),
  ],
};

const sfdComplete: Fixture = {
  nodes: [
    inventoryStock,
    supplier,
    customers,
    { ...orderRate, value: "(200 - Inventory) / Delivery_delay", equation: "(200 - Inventory) / Delivery_delay" },
    deliveryDelay,
  ],
  edges: [
    ...sfdOpenLoop.edges,
    causal("inventory", "order_rate", "-"),
    causal("delivery_delay", "order_rate", "-"),
  ],
};

export const FIXTURES = {
  /** One stock with no initial value, no flows: the very first thing a learner drops on the canvas. */
  bare_stock: {
    nodes: [node("s1", "New stock", "stock")],
    edges: [],
  } satisfies Fixture,

  /** Two variables pointing at each other, no inventory variable yet. */
  cld_two_var: {
    nodes: [demand, orders],
    edges: [causal("demand", "orders", "+"), causal("orders", "demand", "+")],
  } satisfies Fixture,

  /** Key variables present but the arrows do not close a loop. */
  cld_open_loop: {
    nodes: [inventoryVar, orders, demand],
    edges: [causal("inventory", "orders", "-"), causal("demand", "inventory", "-")],
  } satisfies Fixture,

  /** A closed loop whose signs make it reinforcing instead of balancing. */
  cld_reinforcing: {
    nodes: [inventoryVar, orders, demand],
    edges: [causal("inventory", "orders", "+"), causal("orders", "inventory", "+"), causal("demand", "inventory", "-")],
  } satisfies Fixture,

  /** A complete balancing loop with a delay: the task key only returns the "ready for SFD" tip. */
  cld_complete: {
    nodes: [inventoryVar, orders, demand, delayVar],
    edges: [causal("inventory", "orders", "-"), causal("orders", "inventory", "+"), causal("demand", "inventory", "-"), causal("delay", "orders", "-")],
  } satisfies Fixture,

  /** Stock with an inflow and an outflow, but orders do not react to inventory and there is no delay yet. */
  sfd_open_loop: sfdOpenLoop,

  /** Runnable inventory model with the adjustment loop and delay in place. */
  sfd_complete: sfdComplete,

  /** The complete model with one equation referencing a name that does not exist. */
  sfd_bad_reference: {
    nodes: sfdComplete.nodes,
    edges: sfdComplete.edges.map((edge) => (edge.id === "sales" ? { ...edge, equation: "Demand" } : edge)),
  } satisfies Fixture,
} as const;

export function getFixture(id: FixtureId): Fixture {
  return FIXTURES[id];
}

/** Every label a reply could legitimately mention: node labels plus flow-edge labels. */
export function fixtureLabels(fixture: Fixture) {
  return [
    ...fixture.nodes.map((item) => item.label),
    ...fixture.edges.flatMap((edge) => (edge.kind === "flow" && edge.label ? [edge.label] : [])),
  ];
}

/** Label for any node or edge id, used when a diagnostic names elements by id. */
export function labelForId(fixture: Fixture, id: string) {
  return fixture.nodes.find((item) => item.id === id)?.label ?? fixture.edges.find((edge) => edge.id === id)?.label ?? id;
}
