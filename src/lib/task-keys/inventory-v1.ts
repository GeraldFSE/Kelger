import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import type { TaskLeakPatterns } from "@/lib/guidance-guard";
import type { Diagnostic } from "@/lib/model-diagnostics";

/**
 * SERVER-ONLY. The inventory task's expected structure is the pilot's answer
 * key. It is used to detect likely mistakes and to guard guidance against
 * leaking the solution. Never import this module from client components and
 * never send its contents to the browser or into a prompt verbatim.
 */

export const INVENTORY_V1_TASK_VERSION = "inventory-v1";

type RolePattern = { role: string; pattern: RegExp; kinds?: GraphNode["kind"][] };

/** How each expected element is recognised in a learner's model, by label. */
const ROLE_PATTERNS: RolePattern[] = [
  { role: "inventory", pattern: /\binventory\b|\bstock on hand\b/i, kinds: ["stock"] },
  { role: "demand", pattern: /\bdemand\b|\bsales\b|\bfulfil/i },
  { role: "orders", pattern: /\border/i },
  { role: "target", pattern: /\btarget\b|\bdesired\b/i },
  { role: "delay", pattern: /\bdelay\b|\blead time\b/i },
];

/**
 * Answer-key facts used only by the server-side leak guard. Phrasings that
 * reproduce one of these are rejected before they reach a learner.
 */
export const INVENTORY_V1_KEY = {
  requiredLinks: [
    ["inventory", "orders"],
    ["target", "orders"],
    ["orders", "inventory"],
    ["demand", "inventory"],
  ] as const,
  equationFragments: [
    /\(?\s*target\s*(?:inventory)?\s*(?:-|minus)\s*inventory\s*\)?\s*(?:\/|divided by|over)\s*(?:the\s+)?(?:adjustment|delay|lead)/i,
    /\border\s*rate\s*=\s*/i,
  ],
};

export function findRoles(nodes: GraphNode[]) {
  const roles = new Map<string, GraphNode>();
  for (const { role, pattern, kinds } of ROLE_PATTERNS) {
    const match = nodes.find((node) => pattern.test(node.label) && (!kinds || kinds.includes(node.kind)));
    if (match) roles.set(role, match);
  }
  return roles;
}

function reaches(from: string, to: string, adjacency: Map<string, string[]>) {
  const seen = new Set<string>();
  const queue = [from];
  while (queue.length) {
    const current = queue.shift()!;
    for (const next of adjacency.get(current) ?? []) {
      if (next === to) return true;
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

/**
 * Task-specific likely-mistake detection. These are warnings by design: the
 * learner may be mid-construction, and guidance should point at the missing
 * piece without asserting the model is wrong.
 */
export function diagnoseInventoryTask(nodes: GraphNode[], edges: GraphEdge[]): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const roles = findRoles(nodes);
  const inventory = roles.get("inventory");
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));

  if (!inventory) {
    diagnostics.push({ code: "task:missing_inventory_stock", severity: "warning", message: "The model does not yet have a stock that holds inventory.", nodeIds: [], linkIds: [] });
    return diagnostics;
  }

  const inflows = edges.filter((edge) => edge.to === inventory.id && (edge.kind === "flow" || nodeMap.get(edge.from)?.kind === "flow"));
  const outflows = edges.filter((edge) => edge.from === inventory.id && (edge.kind === "flow" || nodeMap.get(edge.to)?.kind === "flow"));
  if (!inflows.length) {
    diagnostics.push({ code: "task:missing_inflow", severity: "warning", message: `${inventory.label} has nothing flowing into it yet.`, nodeIds: [inventory.id], linkIds: [] });
  }
  if (!outflows.length) {
    diagnostics.push({ code: "task:missing_outflow", severity: "warning", message: `${inventory.label} has nothing flowing out of it yet.`, nodeIds: [inventory.id], linkIds: [] });
  }

  // Adjustment loop: some path must leave the inventory stock and return to it.
  const adjacency = new Map<string, string[]>(nodes.map((node) => [node.id, []]));
  for (const edge of edges) adjacency.get(edge.from)?.push(edge.to);
  if (!reaches(inventory.id, inventory.id, adjacency)) {
    const orders = roles.get("orders");
    diagnostics.push({
      code: "task:missing_adjustment_loop",
      severity: "warning",
      message: `Nothing about ${inventory.label} currently feeds back to change how it is replenished.`,
      nodeIds: [inventory.id, ...(orders ? [orders.id] : [])],
      linkIds: [],
    });
  }

  const delay = roles.get("delay");
  if (!delay) {
    diagnostics.push({ code: "task:missing_delay", severity: "warning", message: "The model does not yet represent the time between ordering and receiving stock.", nodeIds: [inventory.id], linkIds: [] });
  }

  return diagnostics;
}

/**
 * Resolves the answer key into concrete leak patterns for this learner's
 * model: label pairs that must not be joined by a link verb, and equation
 * shapes that must not be written out. Only labels already in the model are
 * used, so the guard never learns about elements the learner has not created.
 */
export function inventoryLeakPatterns(nodes: GraphNode[]): TaskLeakPatterns {
  const roles = findRoles(nodes);
  const forbiddenLinkPairs: Array<[string, string]> = [];
  for (const [fromRole, toRole] of INVENTORY_V1_KEY.requiredLinks) {
    const from = roles.get(fromRole);
    const to = roles.get(toRole);
    if (from && to && from.id !== to.id) forbiddenLinkPairs.push([from.label, to.label]);
  }
  return { forbiddenLinkPairs, forbiddenEquationFragments: [...INVENTORY_V1_KEY.equationFragments] };
}
