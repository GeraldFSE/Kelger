# Flow-target import compatibility

## Flow sources (2026-11-02)

`20261102090000_arrows-from-flows.sql` mirrors the deferred target constraint for
sources. `from_node_id` accepts a node or a flow edge in the same project for
causal arrows; physical flows must still start at nodes. Changing a referenced
source flow's kind fails. Deleting nodes or flows removes both incoming and
outgoing information arrows. Trigger functions use a fixed search path and
have public/anon/authenticated EXECUTE revoked. RLS, table privileges and the
existing project-locked, permission-checked mutation RPC are unchanged.

Run these commands only after selecting a disposable full backend branch:

```sh
npx -y @insforge/cli branch switch <disposable-branch-name>
npx -y @insforge/cli db migrations up --to 20261102090000
node scripts/test-flow-import.mjs
node scripts/test-flow-import.mjs /absolute/path/to/export.json
```

The updated rehearsal covers both endpoint directions, original/reversed edge
order, missing/non-flow/cross-project sources (including foreign flows), changing
a source flow's kind, and node/flow deletion cascades. Every write rolls back.
`--print-sql` prints the rehearsal without connecting; the Vitest PGlite test
uses that exact SQL with the real schema and endpoint migrations locally.

File version stays 1; old exports remain valid. Existing models reading a flow
without an arrow now receive the same missing-arrow diagnostic as variables.
Simulation equations and integration do not change. New flow-sourced exports
are rejected by old importers as missing source nodes. An old client receiving
a realtime invalidation reloads then silently drops flow-sourced arrows during
snapshot normalization; its canvas cannot render flow sources either. Incremental
edits do not remove those rows, but a whole-model replacement from that client
can lose them. Refresh all collaborators before using this feature and preserve
an export before switching versions. Apply the migration before deploying the
client; migration alone rewrites no projects. Do not roll back the constraint
while flow-source rows remain.

Audit: flow layout groups physical pipes only; dimensions and unit suggestions
derive stock accounting only from physical edges/legacy flow nodes. Synthesim
uses causal targets, so flow-sourced inputs already suppress constant sliders.
`sim-model`, `sim-engine` and `simulation` keep their equation/physical-flow
semantics; CLD-only paths have no flow edges. Shadows remain node aliases.
Guide JSON preserves raw edge endpoints and its loop summary includes rates.
The inventory adjustment-loop diagnostic uses those same paths; the frozen
inventory task's model, equations and approved values remain unchanged.
The minimap resolves flow endpoints to valve positions; automatic node formatting
continues to rank actual nodes only, since rates move with their physical ends.
Bounded project-card previews can omit flow-ended arrows (their projection has
no edge kind or layout), as they already did for flow targets.

Browser follow-up: verify Link clicks, valve dragging, facing-side rerouting after
moving/renaming flows, curve keyboard editing, polarity/context menus, zoom and
keyboard focus with two signed-in collaborators. Local tests do not replace
authenticated browser or hosted-RPC verification.

The cloud database originally required every arrow target to be a node. Kelger
also supports causal arrows targeting flow edges, so valid exports could fail
with `studio_edges_session_id_to_node_id_fkey`.

Apply pending migrations through `20260916120000_arrows-into-flows.sql` with
`npx -y @insforge/cli db migrations up --to 20260916120000`. The preceding
model-settings migration retains the original two-argument create-project RPC;
settings continue to be saved with the configure-project RPC.

The replacement target constraint is deferred until transaction end. This allows
arrows before their target flows in JSON without weakening same-project or
physical-flow endpoint checks. Target-node and target-flow deletion cascade to
incoming arrows. Public callers cannot execute the trigger functions directly;
normal writes still go through the existing permission-checked, project-locked RPC.

## Verification

Run against a disposable full backend branch first:

```sh
node scripts/test-flow-import.mjs
node scripts/test-flow-import.mjs /absolute/path/to/export.json
```

The rehearsal requires an existing project owner, creates temporary projects
inside a single transaction, reproduces the import RPC's row writes, and deliberately
raises an exception to roll back **all** writes. Only the exact success marker
counts as a pass. It verifies original/reversed order, preserved edge data
(including equations), missing/cross-project/non-flow targets, illegal flow
targets, flow-kind changes, and node/flow deletion cascades.
CLI SQL cannot impersonate a signed-in user, so this is a database integration
test, not an authenticated browser/RPC transport test.

After applying to the parent, rerun the rehearsal and inspect migration history.
No existing project is rewritten. An editor already in a failed-sync state must
be reloaded and the JSON imported again. Export any additional unsaved edits
before reloading; dismissing the warning does not reset failed synchronization.
