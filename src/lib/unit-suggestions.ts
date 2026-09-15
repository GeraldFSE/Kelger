import type { GraphEdge, GraphNode } from "@/lib/demo-model";

/**
 * Units bookkeeping between a stock and the flows that change it. A stock is
 * measured in a quantity (`rabbit`); a flow is that quantity per unit of time
 * (`rabbit/day`). These helpers split and join the two parts and suggest one
 * side's units from the other, so learners are guided toward a consistent
 * model before the dimensional check has to report an error.
 */

export type FlowUnitParts = { quantity: string; time: string };

/** `rabbit/day` → { quantity: "rabbit", time: "day" }; a bare quantity has an empty time. */
export function splitFlowUnits(units: string | undefined): FlowUnitParts {
  const text = units?.trim() ?? "";
  if (!text) return { quantity: "", time: "" };
  const slash = text.lastIndexOf("/");
  if (slash < 0) return { quantity: text, time: "" };
  return { quantity: text.slice(0, slash).trim(), time: text.slice(slash + 1).trim() };
}

export function joinFlowUnits(parts: FlowUnitParts): string {
  const quantity = parts.quantity.trim();
  const time = parts.time.trim();
  if (!quantity) return "";
  return time ? `${quantity}/${time}` : quantity;
}

const TIME_UNIT_PATTERN = /\b(second|minute|hour|day|week|month|year)s?\b/i;

/** The time unit the model already uses in its units (first one found), for projects that never chose one. */
export function inferModelTimeUnit(nodes: GraphNode[], edges: GraphEdge[]): string | null {
  for (const entity of [...edges, ...nodes]) {
    const match = entity.units?.match(TIME_UNIT_PATTERN);
    if (match) return match[1].toLowerCase();
  }
  return null;
}

/** The stock a flow edge fills or drains (the first one found; a stock-to-stock flow uses its source). */
export function connectedStock(edge: GraphEdge, nodes: GraphNode[]): GraphNode | undefined {
  const source = nodes.find((node) => node.id === edge.from);
  const target = nodes.find((node) => node.id === edge.to);
  return source?.kind === "stock" ? source : target?.kind === "stock" ? target : undefined;
}

/** Flow edges attached to a stock, in canvas order. */
export function connectedFlows(stock: GraphNode, edges: GraphEdge[]): GraphEdge[] {
  return edges.filter((edge) => edge.kind === "flow" && (edge.from === stock.id || edge.to === stock.id));
}

/** Suggests `<stock units>/<time unit>` for a flow from the stock it touches; null when the stock has no units. */
export function suggestFlowUnits(edge: GraphEdge, nodes: GraphNode[], timeUnit: string): { units: string; from: GraphNode } | null {
  const stock = connectedStock(edge, nodes);
  const quantity = stock?.units?.trim();
  if (!stock || !quantity) return null;
  return { units: joinFlowUnits({ quantity, time: timeUnit.trim() }), from: stock };
}

/** Suggests a stock's units from the quantity part of a connected flow's units; null when no flow has units. */
export function suggestStockUnits(stock: GraphNode, nodes: GraphNode[], edges: GraphEdge[]): { units: string; from: GraphEdge } | null {
  for (const flow of connectedFlows(stock, edges)) {
    const { quantity } = splitFlowUnits(flow.units);
    if (quantity) return { units: quantity, from: flow };
  }
  return null;
}

/** Distinct quantities of the stocks a flow touches (both ends of a stock-to-stock flow). */
export function flowQuantityOptions(edge: GraphEdge, nodes: GraphNode[]): string[] {
  const options: string[] = [];
  for (const id of [edge.from, edge.to]) {
    const node = nodes.find((candidate) => candidate.id === id);
    const units = node?.kind === "stock" ? node.units?.trim() : "";
    if (units && !options.includes(units)) options.push(units);
  }
  return options;
}

/** Distinct quantities used by the flows attached to a stock. */
export function stockUnitOptions(stock: GraphNode, edges: GraphEdge[]): string[] {
  const options: string[] = [];
  for (const flow of connectedFlows(stock, edges)) {
    const { quantity } = splitFlowUnits(flow.units);
    if (quantity && !options.includes(quantity)) options.push(quantity);
  }
  return options;
}

/** Every distinct unit string already used in the project, so a new element can pick one instead of retyping it. */
export function projectUnitOptions(nodes: GraphNode[], edges: GraphEdge[]): string[] {
  const options: string[] = [];
  for (const entity of [...nodes, ...edges]) {
    const units = entity.units?.trim();
    if (units && !options.includes(units)) options.push(units);
  }
  return options;
}

/** The quantity parts of every unit in the project (`rabbit/day` contributes `rabbit`), for stocks and flow quantities. */
export function projectQuantityOptions(nodes: GraphNode[], edges: GraphEdge[]): string[] {
  const options: string[] = [];
  for (const units of projectUnitOptions(nodes, edges)) {
    const { quantity } = splitFlowUnits(units);
    if (quantity && !options.includes(quantity)) options.push(quantity);
  }
  return options;
}

/** Preferred options first (from the connected element), then the rest of the project's, without repeats. */
export function mergeUnitOptions(preferred: string[], rest: string[]): string[] {
  return [...preferred, ...rest.filter((option) => !preferred.includes(option))];
}
