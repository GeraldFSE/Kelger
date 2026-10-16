# Parameter estimation

The Studio's **Estimate** action fits model parameters to the ordinary least-squares
straight-line trend of observed stocks, variables (including constants), flow nodes
and flow edges. It uses the same
`simulate()` facade, arrow validation, Euler engine and time settings as normal
Studio simulation. Fitting never edits the model. Applying results is explicit.

## Workflow

1. Add observation series, enter time/value rows, paste a spreadsheet table, or
   import setup JSON. Spreadsheet paste opens a column-mapping preview. Missing
   values are excluded, never zero.
   New series use value-at-a-time measurements automatically; a flow's value is
   its rate at that time. There is no measurement selector.
   Several series can be kept in the library, but each estimation fits only the
   selected series. Select one, then Continue. The Parameters step names that
   series and validates only its observations; incomplete or invalid inactive
   series do not block it. The selected series is device-local navigation state and
   included in setup JSON. Imported selections are remapped to their new IDs.
   Each series owns its parameter selections, start values/bounds, fitted summary
   and cached result. New series start empty, even when they observe the same
   element as another series. Parameters stays disabled until its data is valid;
   Results also requires a result belonging to that exact series ID. Switching
   series returns to Observed data and restores only that series' setup/results.
   Observation times must fall within the current model's initial/final time,
   inclusive. Out-of-range entries, pastes and setup imports cannot run estimation;
   imported drafts remain editable so the user can correct them. Changing the
   model time window revalidates the observations.
   The selected series must contain valid values at two or more distinct times
   before continuing to Parameters. Regression uses the original measurements
   with equal weights, independently of the model time grid.
2. Select numeric constant variables and finite lower/upper bounds. Embedded literals and stock initial
   states are not automatically selectable parameters.
3. Run bounded Powell optimisation in a module Web Worker. Cancel terminates the
   worker; obsolete task messages are ignored. Without Worker support the same
   runner is scheduled locally (cancellation is then possible before it starts).
4. Inspect three curves in Results only: **Model (initial)**, **Observed** (the
   regression line with original observation markers), and **Model (estimated)**.
   The model curves span the full model window; the observed trend stops at the
   earliest/latest observation times. The equation, regression RMSE against raw
   observations, and model RMSE against the observed trend have separate labels.
   Prediction-table residuals are estimated model minus observed trend.
   **Save graph (SVG)** downloads these three curves and observed markers, with
   a legend, units, RMSE and run provenance, using the same blue/orange/green
   palette and solid curves as the interactive result.
   Results shares Simulate's chart component: hover anywhere on a curve or
   observation for time/value/units, zoom and drag to pan, and toggle series through
   the legend. Legend buttons also expose point values when focused by keyboard.
   The export uses the saved run even after chart zooming
   or subsequent model edits. Export a versioned estimation setup JSON to reuse the inputs.
   Setup JSON contains observed time/value rows, target IDs, measurement types,
   units, the selected series, selected parameters and bounds, optimiser settings,
   and the versioned fitting target `linear-trend-v1`.
   It excludes the model graph, time settings and computed results; use the
   editor's Export/Import JSON controls for the model itself. Apply only a fresh
   fit to an unchanged model.

The model-confirmation boundary reconciles the editor to the saved graph/revision
before running estimation. Buffered local edits can share a single database
revision; the optimistic editor counter must not make a newly computed fit appear
stale. Edits made while confirmation is in flight are preserved, and actual
model/data/settings changes still invalidate application.

Observed rows, parameter selections/starting values/bounds, optimiser settings,
and full result reports (curves, tables, fitted values and model provenance) are
saved to the project's shared InsForge workspace. Project editors see each other's
changes through the existing authorised `studio:<projectId>` realtime channel.
Tabs, chart interactions and selected series stay local to each editor.
The indicator changes from **Saving estimation…** to **Saved to cloud** after a
confirmed write. A device cache supports recovery; existing device drafts migrate
on first open. Saving is debounced, bounded during continuous edits, and flushed
when closing the dialog or leaving it. Failed cloud loads never overwrite the
database with an empty workspace. Failed saves remain in the device cache and
have a retry action. Saves are serial, idempotent and revision checked. A three-way
merge combines independent observation-cell, parameter and setting edits. Concurrent
edits to the same field, removal of edited data, or competing result replacements
preserve the local recovery draft and offer an explicit shared reload after export.
Reconnect and returning to a visible tab reload the latest authorised workspace.

The database uses normalised workspace/series/observation/parameter rows and bounded
128-item chunks for result arrays and provenance entities. The existing owner's
workspace is canonical; project-read permission allows viewing and project-edit
permission allows changes. Other legacy personal rows remain as recovery records.
Old personal device drafts are archived before adopting an existing shared workspace;
cached full reports migrate only when their fit summaries exactly match the shared
record. These data are not research events. A new device restores full charts and
can apply a still-current fit. Before applying, the client flushes and reloads the
shared workspace and verifies the displayed report is unchanged. The atomic model
RPC checks `expectedEstimationRevision` under the project lock alongside the existing
model revision and time-setting checks. Applied constants use the ordinary shared
model operation, broadcast and undo lifecycle.
Imported setup files restore inputs against the current
project's element IDs. Import appends the file's observation series with fresh
IDs, including when the same file is imported again. Existing series remain
unchanged, including their results and edits received while the file is loading.
Each imported series receives its own parameter
selections and bounds and starts without results. Optimiser settings are loaded
from the file. Combined limits (100 series, 10,000 rows, 30 parameters per series)
are checked before changing the setup. Import never replaces
the model graph or time settings. Older setup
files containing snapshots/reports are accepted, but those fields are ignored.
Device storage still keeps model snapshots as report provenance.
Older setup inputs are upgraded to the regression workflow. Older result reports
and fitted summaries retain their original direct-observation provenance and are
labelled as legacy fits. Their values are available for inspection; they are never
silently relabelled as regression fits or made applicable without rerunning.
Setup format version 2 nests parameter drafts under each series. Version 1 inputs
remain importable. Legacy cached reports are assigned using their comparison's
series ID; a newer selected series never inherits an older series' report.
Ambiguous legacy cloud summaries/drafts without a recoverable owner remain in
recovery storage and are not displayed or applied under an arbitrary series.

## Numerical contract

- Stocks and variables are point measurements; new flow series are instantaneous
  rates. Existing saved/imported interval totals and average-rate series retain
  their original measurement semantics and units for compatibility. The new
  regression workflow rejects interval data with an actionable message; users
  add a value-at-a-time series rather than having totals reinterpreted as rates.
- Observation times can be irregular, differ between series, and need not align
  with the model time step. Baseline and fitted curves retain the model's time
  grid; observed markers and prediction-table rows retain the entered times.
  Point observations between Euler grid times use linear interpolation. Interval
  comparisons integrate left-held Euler rates, including partial grid intervals.
  Totals convert the declared rate's time unit into the simulation time unit.
  Average rates remain in the flow's declared rate units.
- Every integration step must be saved (`SAVEPER = TIME STEP`), as in Studio's
  existing model settings. The fitting objective never uses chart downsampling.
- First fit `trend(t) = intercept + slope * t` by ordinary least squares to the
  selected series. Centre both coordinates relative to actual observations, scale
  their differences and use compensated sums for numeric stability. The stored
  evaluation origin is an exact observation time, avoiding bias from rounding a
  large mean time. Constant
  observations produce a horizontal trend. A straight line can discard peaks,
  oscillations or nonlinear growth; the UI makes this assumption explicit.
- Powell minimises the average squared gap between the simulated model and this
  fixed trend, over the observation time span only. Target samples use the model
  time grid inside that span plus exact endpoints. Partial endpoint segments use
  trapezoidal time weights, normalised to sum to one. Model values at off-grid
  endpoints are linearly interpolated. The line is never extrapolated for fitting.
  Scale is automatically set to observation RMS magnitude, or 1 for all-zero data,
  and is fixed across candidate parameters. Weight/scale controls are not shown;
  legacy saved weight/scale overrides are ignored for Studio fits. The domain
  engine retains multi-series and direct-observation support for compatibility
  (`fitTarget` absent or `observations`), but each Studio request explicitly uses
  `linear-trend-v1`, one selected series, weight 1 and automatic scaling.
- Powell uses scaled coordinates in [0,1], bounded Brent line searches with
  safeguarded parabolic steps and golden-section fallback, endpoint probes and the
  direction-replacement/extrapolation test. Each search retains its known finite
  starting point when other candidates are invalid. Endpoints decode exactly,
  including asymmetric bounds. Convergence requires stable scaled parameters and
  relative objective change; relative tests and direction replacement scale the
  objective first to avoid overflow, underflow and false insensitivity. It is a local,
  derivative-free method, not a global optimisation or uncertainty calculation.
- Invalid simulations receive infinite error. A run with no valid candidates fails.
  Evaluation limits return the best valid candidate, labelled as unconverged.
  A flat sampled objective is labelled insensitive, not a unique identified fit.
- Reports carry `algorithmVersion: "ols-powell-v2"`. Older reports remain available
  for inspection/export but require rerunning before application; their inputs
  remain intact. The optional tag roundtrips through device and shared storage.
- Multiple parameters can compensate for one another. In Thu Flu, contacts and
  transmission enter as a product: infected counts alone cannot separate them.

## Code map

| Module | Responsibility |
| --- | --- |
| `src/lib/estimation-observations.ts` | Table parsing, validation, units and observation predictions |
| `src/lib/powell.ts` | Framework-independent bounded optimiser |
| `src/lib/estimation.ts` | Model snapshots, objective, comparisons and fit provenance |
| `src/lib/estimation-regression.ts` | Ordinary least-squares line, centred evaluation, observed-range sampling and time weights |
| `src/lib/estimation-worker.ts`, `estimation.worker.ts`, `estimation-client.ts` | Worker protocol, execution and cancellation |
| `src/lib/estimation-storage.ts` | Versioned import/export, fitted summaries and device recovery |
| `src/lib/estimation-cloud.ts`, `use-estimation-workspace.ts`, `estimation-sync.ts` | Shared realtime workspace, serial saves, three-way merge and recovery |
| `src/components/studio/parameter-estimation-dialog.tsx` | Three-stage themed shadcn workflow |
| `src/components/studio/estimation-chart.tsx` | Point/interval plots and keyboard chart navigation |
| `src/lib/estimation-graph-export.ts` | Standalone SVG export of result curves and observed data |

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

Workspace persistence also requires `20261016131432_estimation-workspaces.sql`
and `20261016133229_estimation-conflict-response.sql`.
It adds four personal tables plus `studio_load_estimation_workspace` and
`studio_save_estimation_workspace`. Only authenticated project readers can save
their own workspace; the user identity comes from `auth.uid()`. Direct table
writes and anonymous RPC execution are denied. Deletes cascade with the project
or account. Draft saves do not change model revisions, record research events,
or apply parameters. Empty/incomplete drafts are preserved as strings so users
can resume entry; fit-time validation still enforces time bounds and numbers.

Series isolation requires `20261016142426_series-estimation-workspaces.sql` and
`20261016143054_retain-unassigned-estimation-drafts.sql`. The version 2 load/save
RPCs store parameter rows keyed by account/project/series/parameter and compact
fits on their parent series row. Cross-series fit IDs are rejected. Legacy
workspaces upgrade on save without changing graph revisions. Old open tabs cannot
overwrite an upgraded workspace through the version 1 save RPC. Tests exercise
two series using the same parameter with different bounds and fitted values,
sign-out/sign-in recovery, empty new series, owner isolation, rollback and replay.

Shared inputs and outputs require `20261016150255_shared-estimation-sync.sql`.
It was rehearsed on a disposable schema-only backend and applied to the linked
Kelger parent on 2026-10-16.
Version 3 RPCs use the existing project owner's workspace, retain other personal
recovery rows, persist full reports and send `estimation_changed` invalidations.
Anonymous/direct writes remain denied, and old owner tabs cannot overwrite a shared
workspace through the personal version 2 RPC. The apply wrapper checks the optional
shared revision token before delegating to the original model operation; replay of
an already applied operation remains idempotent even after later setup changes.
Migration tests cover two editors, full graph chunk roundtrips, deletion cascades,
cross-series result denial, private access, conflicts and stale-apply rollback.
The disposable-branch SDK rehearsal checks actual realtime delivery for both setup
edits and constants applied by another signed-in editor.

## Verification

Run `pnpm test`, `pnpm typecheck`, `pnpm lint`, and `pnpm build`.
Numerical regression tests include [NIST's certified Norris dataset](https://www.itl.nist.gov/div898/strd/lls/data/LINKS/DATA/Norris.dat),
large offsets, constant/subnormal values, irregular-time weights, and overflow-safe
RMSE/interpolation. Powell tests cover coupled quadratics, constrained optima,
Rosenbrock's curved valley, invalid candidates, exact budget accounting, best-fit
retention and objective scales from `1e-200` to `1e300`. The bounded direction-set
and safeguarded line-search approach is cross-checked against the
[SciPy Powell reference](https://docs.scipy.org/doc/scipy/reference/optimize.minimize-powell.html).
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
