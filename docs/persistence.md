# Scalable model persistence

The Studio's model is a bounded graph, but its persistence contract must not depend on rewriting a whole graph for every edit. Cloud projects use normalized InsForge rows and small, idempotent operations. A versioned `localStorage` copy is kept per project as a recovery draft (export it if a save fails); there is no local-only project mode.

## Cloud save scheduling

- `cloud-save-buffer.ts` debounces moves, node/edge patches and title edits for
  2 seconds, with a 5-second maximum buffering window. Network latency and any
  preceding in-flight request can still delay acknowledgement.
- Consecutive move batches combine by node ID, keeping each final position.
  Consecutive patches combine only for the same entity and preserve explicit
  field clears. Already-dispatched operations are never modified.
- Adds, connections, deletes, formatting and whole-model replacements flush
  earlier work and execute in order. There is no new bulk RPC or schema change:
  distinct operations still use the existing serial operation RPC.
- The optimistic local revision can advance more often than the server revision.
  Writes use the last acknowledged server revision; reconciliation updates the
  canvas after the queue drains. A replacement does not overwrite an unresolved
  remote revision conflict.
- “Saving” covers both buffered and in-flight work. Local recovery copies are
  written before sending a batch and when leaving/hiding the page. Simulation
  and the studio's back links flush and read the confirmed cloud model first.
- Closing a tab with pending writes asks the browser to warn the user. Background
  flushing is best-effort: a browser shutdown or lost network cannot guarantee a
  completed upload. Save errors retain the existing export-draft recovery path.
- Regression checks: `pnpm exec vitest run src/lib/cloud-save-buffer.test.ts
  src/lib/cloud-sync.test.ts` (timing, coalescing, ordering, in-flight edits,
  failure handling and revision conflicts).

## Storage contract

Use a project-scoped relational model. Names below are the target contract; they are intentionally separate from the current local-only implementation so the backend can be introduced behind an adapter.

| Table | Important columns | Purpose |
| --- | --- | --- |
| `studio_projects` | `id`, `owner_id`, `title`, `privacy`, `revision`, `created_at`, `updated_at` | One row per shareable project and its authoritative revision. |
| `studio_nodes` | `id`, `session_id`, `kind`, `label`, `detail`, `value`, `initial_value`, `equation`, `x`, `y`, `created_at`, `updated_at` | One row per variable, stock, flow, cloud, or loop. |
| `studio_edges` | `id`, `session_id`, `from_node_id`, `to_node_id`, `kind`, `polarity`, `label`, `units`, `equation`, `connection_style` (legacy), `curve`, `created_at`, `updated_at` | One row per directed causal or stock-flow connection. Flow connections keep their rate definition on the edge. A causal edge may target a flow edge (`to_node_id` holds the flow edge id) to represent an information link into the rate. |
| `studio_model_operations` | `operation_id`, `session_id`, `actor_id`, `client_id`, `base_revision`, `server_revision`, `operation_type`, `payload`, `schema_version`, `occurred_at` | Append-only audit and replay record for accepted model mutations. |
| `studio_study_assignments` | `session_id`, `team_id`, `condition`, `task_version`, `assigned_at`, `config_revision`, `updated_at`, `updated_by` | Versioned facilitator routing for the `no_ai`, `external_ai`, or `integrated_ai` condition. |
| `studio_study_user_assignments` | `user_id`, `condition`, `config_revision`, `updated_at`, `updated_by` | Versioned facilitator routing that overrides a project fallback for one signed-in user. |
| `studio_simulation_runs` | `id`, `session_id`, `model_revision`, `changed_variable`, `value`, `summary_metrics`, `occurred_at` | Bounded, labelled baseline, parameter, and delay run summaries for comparison graphs and study traces. |
| `studio_research_events` | `id`, `session_id`, `team_id`, `participant_key`, `condition`, `task_version`, `event_type`, `payload`, `occurred_at` | Consent-gated, de-identified process and outcome events for the pilot export. Each entry of the local guide trace (`src/lib/guidance-trace.ts`, `utc2704:ai-trace:<sessionId>`) maps to one row with `event_type = "guide_turn"` and the entry as `payload` (trace version 2: prompt version, answer-request flag, highlights, question, message, outcome, provider, model). |

`session_id` is the existing client-facing project identifier and is required on both entity tables even though the edge endpoints also identify a project. This keeps tenant/project filtering explicit and makes project-scoped queries and row-level security indexable.

## Indexes and constraints

The first migration should add:

- a unique key on `studio_nodes (session_id, id)`;
- a unique key on `studio_edges (session_id, id)`;
- a unique key on `studio_edges (session_id, from_node_id, to_node_id)` to prevent duplicate directed arrows;
- an index on `studio_nodes (session_id, updated_at, id)` for bounded ordered reads;
- an index on `studio_edges (session_id, updated_at, id)` for bounded ordered reads;
- an index on `studio_edges (session_id, from_node_id)` and `(session_id, to_node_id)` for neighbourhood queries and deletion checks;
- an index on `studio_model_operations (session_id, server_revision)` for replay and reconciliation;
- a unique key on `studio_model_operations (session_id, operation_id)` for idempotency;
- a unique key on `studio_study_assignments (session_id)` and an index on `(condition, updated_at)` for bounded facilitator reads;
- a unique key on `studio_study_user_assignments (user_id)` and an index on `(condition, updated_at)` for bounded facilitator reads;
- a unique key on `studio_simulation_runs (session_id, id)` and an index on `(session_id, occurred_at, id)` for bounded run reads;
- an index on `studio_research_events (session_id, occurred_at, id)` and `(condition, event_type, occurred_at)` for facilitator exports;
- foreign keys from nodes, edges, operations, simulation runs, and research events to `studio_projects`;
- deferred endpoint constraint triggers accepting nodes or (for causal arrows only) flow edges in the same project, with deletion cascades in both directions;
- checks for non-empty labels, finite coordinates, valid node kinds, valid polarity, and valid connection styles.

Keep the current-revision update on `studio_projects` inside the same transaction as the entity mutation and operation insert. A server-side mutation or RPC should reject a stale `base_revision`, or return a structured conflict for the client to reconcile.

## Mutation shape

Migration `20261102090000_arrows-from-flows.sql` extends the target-flow contract
to `from_node_id`. A source flow must remain a flow while arrows refer to it;
physical flows still join nodes. Node deletion cascades to attached flows and
their incoming/outgoing arrows. No RLS grants or permission-checked RPCs change.
See [flow rollout and compatibility](flow-import-migration.md).

The UI operation should map directly to one persistence command:

| Studio action | Database work | Notes |
| --- | --- | --- |
| Add node | Insert one `studio_nodes` row, then append one operation | The node ID is generated by the client and remains stable across retries. |
| Add arrow | Insert one `studio_edges` row, then append one operation | Validate both endpoint IDs belong to the same project. |
| Edit node | Update only the changed node columns, then append one operation | Do not replace the project graph. |
| Edit arrow | Update only `kind`, `polarity`, `label`, `units`, `equation`, or `connection_style`, then append one operation | Keep the edge ID stable. |
| Move one node | Update `x` and `y` on one row, then append one operation | Cursor movement is never persisted. |
| Move a selection | Bulk update the changed `x`/`y` pairs in one transaction, then append one operation | One operation payload contains the bounded list of node positions. |
| Delete selected nodes | Delete node rows in one transaction; foreign-key cascade deletes attached edges; append one operation | No client-side edge-by-edge delete loop is needed. |
| Delete one arrow | Delete one edge row, then append one operation | This keeps arrow removal O(1) with the edge ID. |
| Import/restore | Explicit versioned replacement command or checkpoint restore | This is the only operation allowed to replace a whole graph. |

Use a single mutation endpoint or typed repository method for each command. The repository should accept a command and return the authoritative `server_revision` plus the accepted changes, not a fresh unbounded list of every node and edge.

## Operation envelope

The current client operation should evolve toward the following persisted shape:

```ts
type PersistedModelOperation = {
  operationId: string;
  sessionId: string;
  actorId: string;
  clientId: string;
  baseRevision: number;
  serverRevision?: number;
  operationType:
    | "node/add" | "node/update" | "node/move" | "node/delete"
    | "edge/add" | "edge/update" | "edge/delete"
    | "nodes/move" | "session/update" | "model/import";
  payload: Record<string, unknown>;
  schemaVersion: number;
  occurredAt: string;
};
```

Every retry uses the same `operationId`. The server treats a repeated `(session_id, operation_id)` as an already-accepted mutation and returns the existing result. This prevents duplicate nodes/arrows when a request is retried after a network timeout.

## Read and sync rules

- Load a project header, then bounded pages of named node and edge columns. Do not fetch a large JSON graph as the normal editing path.
- Use realtime for accepted operations, presence, cursors, and save status. Do not poll cursors or presence from the database.
- Reconnect from `server_revision`; replay only operations after the last known revision, then request a snapshot/checkpoint if the operation window is compacted.
- Keep periodic snapshots/checkpoints for recovery and cold loads, but never make a snapshot rewrite the hot path for node or arrow CRUD.
- Keep `studio_model_operations.payload` bounded by using one row per command and one batch move payload; reject oversized imports and malformed entity IDs at the boundary.
- Scope every query and mutation by `session_id`, define facilitator-only write policies for study assignments, and define RLS before enabling cross-device persistence.

```mermaid
sequenceDiagram
    participant UI as Studio editor
    participant Repo as Model repository
    participant DB as InsForge database
    participant RT as Realtime

    UI->>Repo: addNode(node) / addEdge(edge)
    Repo->>DB: transaction: entity row + operation row + revision
    DB-->>Repo: accepted mutation + serverRevision
    Repo->>RT: broadcast accepted operation
    RT-->>UI: update peers by operation

    UI->>Repo: deleteNodes(nodeIds[])
    Repo->>DB: batch delete nodes; cascade attached edges
    DB-->>Repo: deleted counts + serverRevision
    Repo->>RT: broadcast one delete operation
```

## Current fallback and migration boundary

Until an InsForge project, authentication policy, schema, and RLS policy are selected, the app keeps using the local snapshot fallback. This is deliberate: the frontend should not claim database durability when only realtime is configured. The first backend implementation should add an InsForge migration and a repository adapter that conforms to the mutation rules above, while leaving the local adapter as the offline path.

The same boundary applies to study administration. The current `/admin` route stores users and assignments in browser `localStorage` for a local prototype; it only lists accounts that have signed in on that browser. A production admin route must authenticate facilitators, expose a protected user directory, persist revisioned user/project assignment records, enforce RLS, and keep an audit trail before it can route participants across devices.
