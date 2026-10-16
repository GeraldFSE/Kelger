/**
 * Shared persistence metadata for model mutations.
 *
 * The local/realtime adapter still owns transport concerns, but keeping these
 * values in a framework-free module gives a future database adapter one stable
 * contract for idempotency and optimistic concurrency.
 */
export const MODEL_SCHEMA_VERSION = 1 as const;

export type ModelOperationKind =
  | "add_node"
  | "move_node"
  | "move_nodes"
  | "format_nodes"
  | "update_node"
  | "estimate_parameters"
  | "add_edge"
  | "update_edge"
  | "update_title"
  | "delete_nodes"
  | "delete_edges"
  | "import_snapshot";

export type ModelOperationType =
  | "node/add"
  | "node/update"
  | "parameters/update"
  | "node/move"
  | "node/delete"
  | "edge/add"
  | "edge/update"
  | "edge/delete"
  | "nodes/move"
  | "session/update"
  | "model/import";

export function operationTypeForKind(kind: ModelOperationKind): ModelOperationType {
  switch (kind) {
    case "add_node":
      return "node/add";
    case "move_node":
      return "node/move";
    case "move_nodes":
    case "format_nodes":
      return "nodes/move";
    case "update_node":
      return "node/update";
    case "estimate_parameters":
      return "parameters/update";
    case "add_edge":
      return "edge/add";
    case "update_edge":
      return "edge/update";
    case "delete_nodes":
      return "node/delete";
    case "delete_edges":
      return "edge/delete";
    case "update_title":
      return "session/update";
    case "import_snapshot":
      return "model/import";
  }
}
