# Parameter estimation

The Studio's **Estimate** action fits model parameters to observed stocks,
variables (including constants), flow nodes and flow edges. It uses the same
`simulate()` facade, arrow validation, Euler engine and time settings as normal
Studio simulation. Fitting never edits the model. Applying results is explicit.

## Workflow

1. Add observation series, enter time/value rows or import CSV/TSV. Spreadsheet
   paste opens a column-mapping preview. Missing values are excluded, never zero.
2. Compare the original model with observations, then select numeric constant
   variables and finite lower/upper bounds. Embedded literals and stock initial
   states are not automatically selectable parameters.
3. Run bounded Powell optimisation in a module Web Worker. Cancel terminates the
   worker; obsolete task messages are ignored. Without Worker support the same
   runner is scheduled locally (cancellation is then possible before it starts).
4. Inspect baseline/fitted plots, raw RMSE, residuals, bounds and termination
   status. Export parameters, comparison CSV, or a versioned setup JSON containing
   the source model snapshot. Apply only a fresh fit to an unchanged model.

Observed data and reports are account/project-scoped IndexedDB data, labelled
**Saved on this device**. They are not synchronised to collaborators or uploaded
as research records. Local reports reopen for inspection but require recomputing
before application. Imported setup files discard executable results and never
replace the current project graph. Exported model snapshots are provenance.

## Numerical contract

- Stocks and variables are point measurements. Flows can be instantaneous rates,
  interval totals, or interval average rates. The UI displays their distinct units.
- Point observations between Euler grid times use linear interpolation. Interval
  comparisons integrate left-held Euler rates, including partial grid intervals.
  Totals convert the declared rate's time unit into the simulation time unit.
  Average rates remain in the flow's declared rate units.
- Every integration step must be saved (`SAVEPER = TIME STEP`), as in Studio's
  existing model settings. The fitting objective never uses chart downsampling.
- Each series contributes `weight * mean(((prediction - observed) / scale)^2)`.
  Automatic scale is observation RMS magnitude, or 1 for an all-zero series.
  It is computed once from the observations, independent of candidate parameters.
- Powell uses scaled coordinates in [0,1], bounded golden-section line searches,
  endpoint probes and the direction-replacement/extrapolation test. It is a local,
  derivative-free method, not a global optimisation or uncertainty calculation.
- Invalid simulations receive infinite error. A run with no valid candidates fails.
  Evaluation limits return the best valid candidate, labelled as unconverged.
  A flat sampled objective is labelled insensitive, not a unique identified fit.
- Multiple parameters can compensate for one another. In Thu Flu, contacts and
  transmission enter as a product: infected counts alone cannot separate them.

## Code map

| Module | Responsibility |
| --- | --- |
| `src/lib/estimation-observations.ts` | Table parsing, validation, units and observation predictions |
| `src/lib/powell.ts` | Framework-independent bounded optimiser |
| `src/lib/estimation.ts` | Model snapshots, objective, comparisons and fit provenance |
| `src/lib/estimation-worker.ts`, `estimation.worker.ts`, `estimation-client.ts` | Worker protocol, execution and cancellation |
| `src/lib/estimation-storage.ts` | Versioned import/export data and scoped IndexedDB storage |
| `src/components/studio/parameter-estimation-dialog.tsx` | Three-stage themed shadcn workflow |
| `src/components/studio/estimation-chart.tsx` | Point/interval plots and keyboard chart navigation |

## Backend rollout

Before enabling parameter application against a deployed backend, apply
`migrations/20261016130000_parameter-estimation.sql` after the existing migrations.
This adds `studio_apply_parameter_estimates(project_id, operation)` without
changing existing operation meanings. The operation has kind `estimate_parameters`
and schema version 1; its payload contains `parameterValues` keyed by node ID.

The RPC locks the project, checks edit permission and the exact fitted revision,
validates at most 30 existing numeric constant variables, updates them atomically,
and records one idempotent operation and one new revision. Other node fields and
the graph are preserved. It also compares `expectedModelSettings` under the same
project lock, since changing time bounds does not increment the graph revision.
Existing consent rules govern the ordinary model-change
event. Anonymous callers cannot execute the RPC. The client never rebases this
operation after a revision conflict. Application creates one local undo entry;
undo/redo reuse the editor's existing history mechanism.

The migration was applied to the linked Kelger backend on 2026-10-16 after testing
on a schema-only branch. Other deployments must still apply it before enabling
parameter application. An old backend can run fits and exports, but application
reports the missing RPC and retains the recovery draft until migration rollout.

## Verification

Run `pnpm test`, `pnpm typecheck`, `pnpm lint`, and `pnpm build`.
Tests cover the pure optimiser, observation semantics and time scaling, the real
simulation/worker pipeline, IndexedDB persistence, the React workflow, stale fits,
permissions, cancellation and grouped undo/redo. The migration suite runs the real
base schema and new RPC on PGlite Postgres with test-only auth/realtime boundaries;
it checks atomicity, rollback, idempotency, authorisation and revision conflicts.
For deployed read-only checks, run `pnpm verify:backend`. On a disposable backend
branch, add `--rehearse` to exercise real SDK signup/sign-in and authenticated model
and parameter RPCs. The test project is removed; delete the disposable branch to
remove its synthetic account. It does not verify interactive browser login.
See `docs/backend-rollout.md`.
