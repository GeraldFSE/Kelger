# Kelger backend rollout

Fresh InsForge project: nodal, ap-southeast, created 2026-09-14 UTC. No previous
project existed in the selected account; nothing was deleted. Migration
`20260914171358_nodal-backend.sql` initializes this empty backend; it does not
modify an existing production database.

Security: `studio_profiles.is_admin` is not browser-writable. `studio_identity`
provisions it from the authenticated, verified email allowlist. Admin checks
recheck both the protected flag and verified identity. Only the requested
account can qualify. Local prototype credentials do not grant cloud admin access.
Project owner/shared users can edit; admin can read all projects. Owner identity,
revision, assignments and roles can only change through checked database RPCs.

Model persistence: separate bounded node/edge rows with project-scoped foreign
keys, idempotent operation IDs and optimistic revision checking. Imports replace
the graph explicitly; ordinary commands update just affected entities. Recovery
snapshots are taken for imports and every 50 revisions. Realtime notifications
invalidate data; clients reload authoritative state rather than trusting a peer's
model broadcast. Local history is retained as a cache, not authoritative cloud data.

Study records are opt-in per project. Consent is recorded by its owner; no old
chat trace is uploaded. Events contain only type, revision, condition, task
version, time, and optional simulation error count. They exclude model content,
chat text, names and email. Rubric and assessment scores are manually entered by
the administrator as percentages, never inferred from editing activity. Missing
scores remain null. Group changes are locked after events or scores exist.

The comparison unit is a project, with distinct owners displayed separately.
Multiple projects from one owner are not independent participants. Filter one
task version before comparing outcomes. Descriptive comparisons are not causal
evidence; no significance or learning-improvement claim is generated.

Verification plan: apply on the empty project; test anonymous and authenticated
non-admin reads/writes, self-promotion denial, admin-only RPC denial, consent
gating, idempotent operations, revision conflicts, malformed edge rollback, then
run unit tests, typecheck, lint and build. Validate admin UI after the owner
registers and verifies the requested email. Platform login is not an app account.

## Try it

1. Open `/studio` and create/verify an app account. Device-only logins were
   removed on 2026-10-12 and are not migrated. The verified allowlisted account is provisioned as admin
   when the app checks `studio_identity`; no manual role edit is needed.
2. Create a private project, add nodes/flows, wait for Saved, then reload.
   Equations and units must survive. Clear a unit/equation and reload again.
   Old models can be explicitly copied using **Local drafts → Copy to cloud**.
   Local copies are retained, including if an upload fails.
3. As admin, open `/admin`. All cloud projects appear, 50 per page, including
   other users’ private projects (read-only inspection). Assign one of the three
   groups and a common task version before collecting research data.
4. The project owner enables **Allow study data collection…** in the studio project
   menu. Consent applies to new records, not historical local activity. Run a
   simulation, then enter assessed outcomes under the project's admin controls.
5. Keep `/admin/analytics` open in another tab. New records invalidate the view
   over realtime. Disconnect the network to check the disconnected state; use
   Refresh now after an error. Compare the same task version, not pooled tasks.
6. With a separate ordinary account, direct visits to `/admin`,
   `/admin/analytics`, and `/account/analytics` must redirect. Calls that try to
   change `is_admin`, assignments, or outcomes must fail. A private project
   belonging to another ordinary user must not load.

Withdrawn consent stops new events and excludes the project's assessed scores
from current comparisons; already-consented process events are retained and
still counted. Simulation errors are client-reported process data, not verified
assessment results. Guide requests count attempts, including provider failures.
Do not enable research recording until the approved consent/protocol supports it.

## Verification performed

- Both migrations applied to the new backend.
- All eight app tables have RLS enabled; authenticated clients have no direct
  INSERT/UPDATE grants. Anonymous users have no analytics/identity RPC execution.
- Anonymous identity helpers return false for admin/read/edit.
- 121 tests pass, including forged guide-condition denial, read-only guide
  denial, authoritative model grounding, missing-vs-zero scores and field clearing.
- Typecheck, lint and production build pass.
- Running app: anonymous `/admin` and `/admin/analytics` requests redirect to
  `/sign-in` (307); `/studio` responds successfully.

Signed-in end-to-end checks (cross-account project access, live notifications,
idempotent operations and revision-conflict recovery) still require verified app
accounts. No test accounts, participant records or fabricated outcomes were added.

## Model settings (2026-09-16)

Apply `migrations/20260916090000_model-settings.sql` to add
`studio_projects.model_settings` and the updated `studio_create_project`,
`studio_load_project` and `studio_configure_project` functions. Until it is
applied, project creation still succeeds (the client calls the old
two-argument `studio_create_project`), the time bounds live only in the
creator's browser, and the Studio shows a warning toast at creation. Not yet
applied to the hosted `nodal` project as of this note.

## Arrows into flows (2026-09-16)

Apply `migrations/20260916120000_arrows-into-flows.sql` before cloud projects
can store a causal arrow whose target is a flow edge (`to_node_id` = the flow's
id). It replaces the node foreign key on `studio_edges.to_node_id` with a
validation trigger (node or flow edge in the same project) and a cascade that
deletes arrows into a deleted flow. Until it is applied, such arrows are
rejected by the backend on save. Not yet applied to the hosted `nodal` project.

## Replacement instance `kelger` (2026-10-12)

A fresh InsForge project, `kelger` (ap-southeast,
`https://f6xawdxq.ap-southeast.insforge.app`), was created in a separate
account and linked to this directory; `.insforge/` and `.env.local` stay
untracked. All eight migrations through `20261010120000_shadow-variables.sql`
were applied in order with `insforge db migrations up --all`. Verified: ten
`studio_*` tables with RLS enabled, nineteen `studio_*` functions, realtime
channels `studio:%`, `nodal:admin` and `nodal:assistance`, `authenticated`
holds only SELECT on the tables, and `anon` cannot execute
`studio_is_admin` or `studio_create_project`.

It starts empty: no accounts, projects or outcomes were copied from `nodal`.
The admin allowlist in `20260914171358_nodal-backend.sql` is unchanged, so only
that verified email is provisioned as admin on this instance. Signed-in
end-to-end checks have not been run against it yet.

Fix (2026-10-12): on a fresh database the original node check is auto-named
`studio_nodes_check`, so the shadow-variables migration left it in place and
saves containing a `<Time>`-style shadow node failed with
`violates check constraint "studio_nodes_check"`.
`20261012120000_drop-legacy-node-check.sql` drops it when the replacement
`studio_nodes_data_check` exists; it is a no-op on `nodal`. Applied to `kelger`.
`insforge config apply` was also run so the live auth settings match
`insforge.toml` (email verification off).
