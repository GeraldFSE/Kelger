# Kelger backend rollout

Current status (2026-10-12): the linked InsForge project is **Kelger** in
ap-southeast (`https://94ziew7a.ap-southeast.insforge.app`). It has the same
project ID as the backend previously referred to as Nodal; it is not a separate
empty replacement. Existing accounts and project data remain in place. The
local CLI link, `.env.local`, and hosted app all point to this backend.

Historical migration filenames and schema identifiers retain their original
names. Product-level realtime channels were migrated to the `kelger:` prefix
with `20261012131850_kelger-realtime-channels.sql` and
`20261012132016_fix-kelger-admin-subscription.sql`.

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
   Old local-only models (removed 2026-10-12) are moved by exporting their
   JSON and importing it into a new cloud project.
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
applied to the hosted backend at the time of the original note; it has since
been applied to Kelger.

## Arrows into flows (2026-09-16)

Apply `migrations/20260916120000_arrows-into-flows.sql` before cloud projects
can store a causal arrow whose target is a flow edge (`to_node_id` = the flow's
id). It replaces the node foreign key on `studio_edges.to_node_id` with a
validation trigger (node or flow edge in the same project) and a cascade that
deletes arrows into a deleted flow. The migration was not yet applied when
this original note was written; it has since been applied to Kelger.

## Node import constraint fix (2026-10-12)

On a fresh database the original node check is auto-named
`studio_nodes_check`, so the shadow-variables migration left it in place and
saves containing a `<Time>`-style shadow node failed with
`violates check constraint "studio_nodes_check"`.
`20261012120000_drop-legacy-node-check.sql` drops it when the replacement
`studio_nodes_data_check` exists. Both the shadow-variable and cleanup
migrations are applied to the linked Kelger backend.
`insforge config apply` was also run so the live auth settings match
`insforge.toml` (email verification off).
