import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import type { TaskLeakPatterns } from "@/lib/guidance-guard";
import type { Diagnostic } from "@/lib/model-diagnostics";
import { diagnoseInventoryTask, inventoryLeakPatterns, INVENTORY_V1_TASK_VERSION } from "@/lib/task-keys/inventory-v1";

/**
 * SERVER-ONLY registry of task answer keys. The route selects the key by the
 * study assignment's `taskVersion`; unknown versions add no task diagnostics.
 */
const TASK_DIAGNOSERS: Record<string, (nodes: GraphNode[], edges: GraphEdge[]) => Diagnostic[]> = {
  [INVENTORY_V1_TASK_VERSION]: diagnoseInventoryTask,
};

const TASK_LEAK_PATTERNS: Record<string, (nodes: GraphNode[]) => TaskLeakPatterns> = {
  [INVENTORY_V1_TASK_VERSION]: inventoryLeakPatterns,
};

export function taskLeakPatterns(taskVersion: string | undefined, nodes: GraphNode[]): TaskLeakPatterns | undefined {
  if (typeof window !== "undefined") throw new Error("Task answer keys are server-only");
  if (!taskVersion) return undefined;
  return TASK_LEAK_PATTERNS[taskVersion]?.(nodes);
}

export function diagnoseTask(taskVersion: string | undefined, nodes: GraphNode[], edges: GraphEdge[]): Diagnostic[] {
  if (typeof window !== "undefined") throw new Error("Task answer keys are server-only");
  if (!taskVersion) return [];
  return TASK_DIAGNOSERS[taskVersion]?.(nodes, edges) ?? [];
}
