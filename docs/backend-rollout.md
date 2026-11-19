# Kelger backend rollout

Current local setup (2026-10-16): this directory links to **kelger**, project
`8f620726-7284-4855-91cd-dabf912fa79e`, in ap-southeast
(`https://f6xawdxq.ap-southeast.insforge.app`). The CLI link and `.env.local`
point to this project; hosted frontend environment settings are separate.
The account already contained this backend, so no replacement project was created.

All 19 repository migrations, through `20261016150255_shared-estimation-sync.sql`,
are applied. Parameter application and personal estimation workspaces were first
tested on schema-only verification branches and merged after reviewing
conflict-free previews. Observed table data, parameter selections and bounds,
optimiser settings and last fitted parameter values are account/project-scoped
cloud data, with normalised rows, RLS, serial idempotent saves and revision checks.
Parameter drafts and fitted summaries are scoped to an observed series ID. The
two series-scope migrations were rehearsed on a disposable schema-only backend
before applying the same migration files to the parent. SDK tests verified
independent bounds/fits, empty new series and sign-out/sign-in restoration. Old
workspace-wide writes are rejected after upgrading a workspace to version 2.
The app uses the project anon key; CLI/admin credentials remain outside tracked
files. No existing model was used as a write-test fixture.

Shared estimation uses `20261016150255_shared-estimation-sync.sql`, rehearsed on a
disposable schema-only branch and applied to the linked parent on 2026-10-16.
It makes the owner's workspace canonical
for project readers/editors, adds bounded result/provenance chunks, version 3 RPCs,
and `estimation_changed` realtime notifications. Other personal recovery rows remain
intact. Apply operations include a shared-estimation revision guard in addition to
the model revision/time settings. Real SDK checks passed for two authenticated users,
full graph restoration, both realtime events, private access denial and stale
application rejection. The synthetic project and backend branch were removed.
Other deployments must apply the migration before running the new frontend.

Run `pnpm verify:backend` for SDK connectivity, anonymous denial, RPC grants,
RLS and realtime configuration checks. `pnpm verify:backend --rehearse` is allowed
only while linked to a disposable backend branch. It uses real SDK signup and
password sign-in, creates a synthetic model, checks application/replay/rollback,
cloud estimation restoration after sign-out/sign-in, conflicts, two-user shared
inputs/full graphs, realtime notifications and stale-apply denial, then removes the
test project. Delete the disposable branch afterwards
to remove its synthetic accounts. It does not verify browser login. For an
isolated SDK test without repointing the running app, set
`INSFORGE_VERIFY_ENV_FILE` to a private env file containing the branch URL/anon
key; the script requires its backend to match the current CLI link.
The main project blocks SQL identity impersonation and unrestricted SQL execution;
leave these protections enabled.

Historical migration filenames and schema identifiers retain their original
names. Product-level realtime channels were migrated to the `kelger:` prefix
with `20261012131850_kelger-realtime-channels.sql` and
`20261012132016_fix-kelger-admin-subscription.sql`.

Security: `studio_profiles.is_admin` is not browser-writable. `studio_identity`
provisions it from the authenticated account and the exact email allowlist
(two addresses since 2026-11-13). Admin checks recheck both the protected flag and allowlisted identity.
The linked Kelger project has email verification disabled, so the allowlist does
not depend on the `email_verified` column. Local prototype credentials do not
grant cloud admin access.

On 2026-11-02, `20261102142213_fix-admin-allowlist-verification-gate.sql` was
applied to Kelger after the `tkl48leon@gmail.com` account was found with
`email_verified=false`; the previous gate therefore hid the Admin menu despite
the address being allowlisted. The migration preserves the three-address
allowlist for both identity provisioning and server-side authorization.

On 2026-11-13, `20261113124232_remove-unclaimed-admin.sql` removed
`elkanchua@gmail.com` from the allowlist in both `studio_identity` and
`studio_is_admin`. The address had no account, and with email verification
disabled anyone could have signed up with it and become admin. The
allowlist is now `tkl48leon@gmail.com` and `fongshaoen53@gmail.com`. Because
verification is off, only list addresses whose owner has already signed up;
re-add an address in a new migration once its account exists.

The admin console's overview comes from `studio_admin_overview(user_offset,
project_offset)`, an admin-only security-definer RPC that returns totals and at
most 50 account and 50 project rows per page
(`20261102120000_admin-roster-and-activity.sql`).
`20261102160150_admin-project-identities-activity.sql` adds creator and
latest-editor avatars, a saved-edit count and seven-day model changes to each
project row. Both read existing account, project and saved-operation records
only; they add no participant telemetry or UX scores, and non-admin callers are
rejected.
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
   removed on 2026-10-12 and are not migrated. An allowlisted account is
   provisioned as admin when the app checks `studio_identity`; no manual role
   edit is needed.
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
5. Keep `/admin` open in another tab. New records invalidate the view
   over realtime. Disconnect the network to check the disconnected state; use
   Refresh now after an error. Compare the same task version, not pooled tasks.
6. With a separate ordinary account, direct visits to `/admin`,
   `/admin/analytics`, and `/account/analytics` must redirect. Calls that try to
   change `is_admin`, assignments, or outcomes must fail. A private project
   belonging to another ordinary user must not load.

Withdrawn consent stops new events and excludes the project's assessed scores
from current comparisons; already-consented process events are retained and
still counted. Simulation errors are client-reported process data, not verified
assessment results. Historical guide requests counted attempts, including provider
failures; the AI guide was removed in November 2026, so no new ones are recorded.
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

## Retire AI assistance (2026-11-13)

`migrations/20261113123818_retire-ai-assistance.sql` was applied to the live
`kelger` project after the AI guide was removed from the app. It revokes
execute on `studio_assistance_status()` and `studio_set_assistance(boolean)`
from `authenticated`, disables the `kelger:assistance` realtime channel and
drops its `assistance_status_subscribe` policy. No rows were deleted: the
`studio_assistance_*` tables and historical `guide_request` events remain.
Verified afterwards: `authenticated` cannot execute either RPC, the channel
is disabled, and the migration appears in `db migrations list`. No new manual
backup was taken (the one-backup quota holds `pre-restore-2026-11-13`); the
file contains the undo SQL.

## Production deployment (2026-10-12)

Deployed to InsForge hosting (Vercel-backed) with
`npx -y @insforge/cli deployments deploy .` from the repo root:
**https://kelger-backup.insforge.site** (custom slug set 2026-11-13; the default `https://f6xawdxq.insforge.site` still works) — deployment `8aec8a8c` (2026-11-20), commit `603fdaa` (issue highlights clear when the Issues panel closes); the first build without the AI guide was `5d5d6876` (2026-11-13), commit `8ef7434`.
Persistent deployment env vars are `NEXT_PUBLIC_INSFORGE_URL` and
`NEXT_PUBLIC_INSFORGE_ANON_KEY` (project `kelger`); the app needs no AI
provider keys (the AI guide was removed in November 2026). Checked live: `/`
renders, `/studio` redirects to `/sign-in`, and the sign-in form is backed by
InsForge (no "backend not configured" notice). Signed-in flows were not
exercised against production.
