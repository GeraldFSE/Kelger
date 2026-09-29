# Flow-target import compatibility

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
