# SFD simulation: semantics, functions, delays and tests

Causal information arrows may start at a flow edge and end at a variable, stock
or another flow. They expose the rate in the target's Causes and satisfy the
missing-information-arrow check. They never transfer material: stock accounting
uses physical flows, and equation evaluation/dependencies remain equation-driven.
Older models reading rates without arrows still parse; strict Studio runs now
ask for the missing arrow. Engine runs without `requireArrows` remain unchanged.

The engine is a deterministic, Vensim-style stock-and-flow simulator scoped to
the P0 inventory task. It is not full Vensim parity and there is no `.mdl`
import. This page is the contract: what the engine computes, which functions
and delays are supported, and how a run is checked.

Code map: `src/lib/equation.ts` (parser and pure functions), `src/lib/sim-model.ts`
(canvas graph → UI-independent `SimulationModel`, structured issues, parameter
and delay discovery), `src/lib/sim-engine.ts` (time loop, INTEG, level
functions), `src/lib/simulation.ts` (`simulate()` and the legacy
`simulateModel()` facade), `src/lib/simulation-runs.ts` (run metadata, summary
metrics, guide summary), `src/lib/inventory-task-model.ts` (the frozen task).

## Time semantics

| Control | Meaning |
| --- | --- |
| `INITIAL_TIME` / `INITIAL TIME` | First time point. |
| `FINAL_TIME` / `FINAL TIME` | Last time point. `FINAL TIME − INITIAL TIME` must be a positive whole multiple of the time step; invalid windows are rejected. |
| `TIME_STEP` / `TIME STEP` / `DT` | Integration step (`> 0`). |
| `SAVEPER` | Output interval. In the Studio it always equals `TIME STEP` (results are saved every step); the engine still accepts any whole multiple for programmatic runs. |
| `TIME` | Current time, exact on the grid (`INITIAL TIME + n × TIME STEP`, rounded to 1e-9). |

At each grid point the engine evaluates every equation in dependency order
against the current stock levels, records the rates, then advances every stock
with explicit Euler (`INTEG`):

```text
stock(t + dt) = stock(t) + (Σ inflows(t) − Σ outflows(t)) × dt
```

A stock may also carry its own **INTEG equation** (Vensim: `Stock =
INTEG(net rate, initial)`), entered in the equation editor's `= INTEG (` box.
When it is empty the net rate is the diagram's `Σ inflows − Σ outflows`; when
it is set it defines the net rate itself and the connected flows are still
drawn and evaluated but not summed. Its units are checked as the stock's units
per time, and its names are validated like any other equation.

Stocks follow ordinary Euler accounting, including negative levels. No stock
is silently clamped, since clamping one end of a transfer creates material.
`allowNegativeStocks: false` stops a run with a `negative_stock` diagnostic when
an update would cross zero. Express physical limits in the outflow equation;
the frozen inventory task already does this by defining
`Sales = MIN(Customer_demand, Inventory / TIME_STEP)` as Vensim models do.
Runs are bounded to 50 000 integration steps; since the Studio saves every
step, up to 50 001 points are kept (both endpoints count), so a 1 600-year
course model at TIME STEP 1/16 (25 601 points) runs as it does in Vensim. An off-save-grid final
endpoint is still included. Explicit NaN/infinite controls, nonpositive steps,
and save intervals that are not whole step multiples are errors; controls that
are omitted use defaults. Settings never silently change to make a run valid.

## Model settings (time bounds)

A project's time bounds are chosen when it is created — **Units for Time**
(second … year), **INITIAL TIME**, **FINAL TIME** and **TIME STEP** (a
typed positive number; Vensim's powers of two, 1 … 1/32, are offered as
suggestions because they land exactly on the time grid) — and can be changed later from
the studio menu (**Model settings…**, the same fields) or the Simulate panel. `src/lib/model-settings.ts` validates them (finite,
`FINAL > INITIAL`, window a whole multiple of the step, at most 50 000
steps) and converts them to `SimulationSettings` with `savePer = timeStep`.
They are stored per project on the device (`utc2704:session-settings:<id>`,
`model` field) and, with the backend, in `studio_projects.model_settings`
(migration `20260916090000_model-settings.sql`: `studio_create_project` gains
an optional `model_settings` argument, `studio_load_project` returns
`modelSettings`, and editors may update it through `studio_configure_project`).
The client stores the settings through a second call so a backend that has not
run the migration still creates the project and falls back to the device copy.

**Export JSON** writes the time bounds as an optional `modelSettings` object
(`timeUnit`, `initialTime`, `finalTime`, `timeStep`) in the same
`utc2704-session` v1 file; a project without a chosen time unit omits it.
**Import JSON** validates it with `parseModelSettings` (an invalid object
rejects the whole file) and applies it to the destination project: the device
copy always, and `studio_configure_project` for an editable cloud project, with
a warning toast if the backend cannot store it. Files without `modelSettings`
keep the destination's current time bounds. Settings never enter the
`import_snapshot` graph operation. `thu-flu-sfd.json` carries the Thu Flu
reference model's bounds (0–6 months, step 1/16). Import also moves the whole model to the middle of the canvas (`centerModelOnCanvas` in `src/lib/canvas.ts`: one grid-aligned offset, so loop sizes and arrow curves are unchanged) before the `import_snapshot`, and recentres the view.

## Enter equations

Click a flow arrow and edit its **Rate equation** and **Units**. Variables and
stocks use the same **Rate equation** label in the inspector (a stock's box is its
optional `INTEG` override). Stocks have an initial
level and units; the connected rates determine accumulation. Names containing
spaces can be typed as displayed (`Order rate`) or with underscores (`Order_rate`),
case-insensitively. Operators delimit names: `test variable + other variable`.
Repeated spaces, tabs and line breaks within a name are treated as one space.
Names containing punctuation still use their underscore aliases. The editor's
**Inputs** column lists each input by its canonical snake_case reference
(`cancer_progression` for “Cancer Progression”) and clicking it inserts exactly
that text. A connected input (an arrow points in) that the parsed equation does
not reference is shown in red with “Not used in equation”
(`missingEquationInputs` in `src/lib/equation-causes.ts`); an unfinished draft
that does not parse never flags inputs. Equations and unit
strings are included in JSON export/import. Dependencies come from the
equations, not from node order or arrow direction.

A variable whose equation is a plain number is a **parameter** (sensitivity
candidate). A parameter is a **delay** when a delay function reads it as its
delay time, or when its name contains "delay", "lead time" or "adjustment
time". The Simulate panel lists both.

## Supported functions

| Function | Meaning |
| --- | --- |
| `STEP(height, start)` | Zero before start, then height. |
| `RAMP(slope, start, end)` | Linear increase from start, holds at end; end <= start means no end. One/two-argument forms remain supported. |
| `PULSE(start, duration)` | Uses the half-step test time described below; zero duration means one `TIME_STEP`. Multiply by a rate. |
| `PULSE TRAIN(start, duration, repeat, end)` | Repeats pulses through the last start at or before `end`, with duration at least one `TIME_STEP` (alias `PULSE_TRAIN`). |
| `IF THEN ELSE(condition, yes, no)` | Evaluates only the chosen branch. `IF(...)` and `IF_THEN_ELSE(...)` are aliases. |
| `WITH LOOKUP(x, ((x0,y0), (x1,y1), …))` | Linear interpolation over literal pairs, holding the first/last value outside the range. Vensim's leading chart-axis range `([(x0,y0)-(x1,y1)], (x0,y0), …)` is accepted and ignored, so equations pasted from Vensim work. |
| `LOOKUP(x, x0, x1, …, y0, y1, …)` | Same lookup in the positional format. |
| `MIN`, `MAX`, `ABS`, `SQRT`, `EXP`, `LN`, `SIN`, `COS`, `TAN` | Numeric functions. |
| `LOG(x)` / `LOG(x, base)` | Natural log, or log to the given base. |
| `POWER(base, exponent)` | Same as `base ^ exponent`. |
| `ZIDZ(a, b)` | `a / b`, or 0 when `ABS(b) < 1e-6`. |
| `XIDZ(a, b, x)` | `a / b`, or `x` when `ABS(b) < 1e-6`; only the selected branch is evaluated. |

Functions are case-insensitive. Builtins: `TIME`, `TIME STEP` / `TIME_STEP` /
`DT`, `INITIAL TIME`, `FINAL TIME`, `SAVEPER`. Operators: `+ - * / ^ < > <= >= = <>`,
plus `==` and `!=` aliases. Powers are right-associative; `-2^2` is -4. Plain
`/` by zero is a simulation error naming the element; use `ZIDZ`/`XIDZ` to
define it. Unsupported syntax is rejected, not executed.

STEP/PULSE use Vensim's half-step comparison time (`TIME + TIME_STEP / 2`).
STEP is active when that time is strictly after its start; PULSE additionally
requires it to be strictly before its end. Narrow positive-width pulses can
still be missed; a zero-width pulse lasts one step. Use a smaller time step
to test numerical convergence. Frozen inventory input times are grid-aligned,
so this correction does not change its approved trajectories.

## Delay semantics

Delay and smoothing functions are level-based: each call site keeps its own
state, initialised at `INITIAL TIME` and advanced with the same Euler step as
the stocks. Their output at time `t` comes from that state, so a delayed input
does **not** create a same-step (algebraic) dependency — a loop that closes
through a delay is legal, like one that closes through a stock.

| Function | Semantics |
| --- | --- |
| `DELAY1(input, delay)` / `DELAY1I(input, delay, initial)` | First-order exponential delay: one level `L`, `output = L / delay`, `dL/dt = input − output`. `L` starts at `input(t0) × delay` (or `initial × delay`), so the first output equals the input (or `initial`). Conserves material. |
| `DELAY3(input, delay)` / `DELAY3I(input, delay, initial)` | Three first-order stages of `delay / 3` in cascade; output is the third stage's drain. Mean transit time equals `delay`; a pulse comes out as a smooth hump. |
| `DELAY FIXED(input, delay, initial)` | Pipeline with the delay captured at `INITIAL_TIME`, rounded to a whole number of steps with a minimum of one step. Returns `initial` before the first delayed input arrives. Alias `DELAY_FIXED`. |
| `SMOOTH(input, delay)` / `SMOOTHI(input, delay, initial)` | First-order exponential smoothing: `output = L`, `dL/dt = (input − L) / delay`. Starts at `input(t0)` (or `initial`). |
| `SMOOTH3(input, delay)` | Three smoothing stages of `delay / 3`. |

For exponential delays/smoothing, `delay` may be a variable and change during the run. `DELAY1/3`
and `SMOOTH` require `delay > 0`; `DELAY FIXED` requires `delay >= 0`. Violations
are simulation errors naming the element and its equation. `DELAY FIXED` uses
only the initial delay value, even if its expression changes later, and stores
at most 50 000 queue entries per call site. If a delay's input
is computed later in the evaluation order than the delay itself, the initial
state is taken from a second pass at `INITIAL TIME`; if the input cannot be
evaluated at all then, the explicit `initial` argument (or 0) is used.

Every call site is initialized at the start, including nested functions and
inactive IF branches. All delay inputs are evaluated against the same old
state before any next state is committed. A delay in an inactive IF branch
continues to advance; lazy IF protects ordinary arithmetic in unused branches,
but does not suspend stateful functions. Delay update failures retain the
originating element ID, equation and time. Fixed queues use a ring buffer.

The Simulate panel's **Delay to test** control overrides a delay parameter for
one run (`delayId` / `delayValue`). When a model has no delay parameter, the
legacy **Global flow delay** applies `DELAY FIXED` to every rate's effect on its
stocks; it is kept for older models and is not a model-specific delay.

Not supported: `DELAY N`, `DELAY MATERIAL`, `DELAY INFORMATION`, `SMOOTH N`,
`FORECAST`, `TREND`, subscripts, stochastic functions, named graphical lookups,
or automatic unit conversion.

## Simulation issues

Every failure is a `SimulationIssue` with `code`, `severity`, `message`,
`nodeIds`, `linkIds`, and — for equation problems — `variableId`, `equation`
and the `time` at which it happened. Errors stop the run; warnings are shown
as model notes. Codes: `missing_stock`, `missing_name`, `duplicate_name`,
`missing_initial_value`, `missing_equation`, `invalid_equation`,
`unknown_variable`, `unsupported_function`, `circular_dependency`,
`invalid_stock_flow`, `delay_nonpositive`, `invalid_time_step`,
`invalid_time_range`, `invalid_save_period`, `nonfinite_result`, `negative_stock`,
`division_by_zero`, `invalid_argument`, `units_invalid`, `unknown_parameter`,
`step_limit`. Issues reach the Issues panel through
`simulationIssueDiagnostics`, which keeps the engine's element IDs.

## Runs, variations and summary metrics

The Studio header offers three run kinds — `simulate`, `slider` and
`sensitivity` (Vensim's Sensitivity2All, below).

**Simulate on each slider change** (`src/lib/synthesim.ts`, Vensim's
SyntheSim): pressing the button turns the canvas live. Every constant gets a
slider beneath it (only constants that no causal arrow points into), seeded
with its `=` value and using Vensim's SyntheSim range (checked in Vensim PLE
10.4): with `m` the smallest power of ten at or above |v| (never below 1), a
non-negative constant slides over −m … 2m and a negative one over −2m … m, in
steps of m / 100 — 0.4 → −1 … 2, 25 → −100 … 200, 2000 → −10000 … 20000,
−30 → −200 … 100, 0 → −1 … 2. Every stock, flow and computed variable shows a
small axis-free sparkline of its trajectory over the project's time bounds
(long runs are drawn from a peak-preserving downsample, `downsampleSeries`). Moving
a slider re-runs the whole model (once per animation frame) with all slider
values as `parameterOverrides`; model edits while the mode is on re-run too.
The button becomes Pause; pressing it (or Esc) hides the overlays. Slider
values are never written to the model. While the mode is on, constants that
are deleted lose their slider, constants that are added gain one at their
value, and an edit that breaks the run is reported once as a toast. A level
function is not allowed inside a stock's INTEG box (put it in a flow or
variable). `src/lib/simulation-integration.test.ts` pins these behaviours
and checks that slider mode, comparison runs and the Simulate button agree.

**Simulate on sensitivity** (`src/lib/sensitivity.ts`, Vensim's
Sensitivity2All): every constant (each plain-number variable, whether or not an
arrow points into it) is run at −10 % and +10 % of its value with the
project's time bounds, and one **variable of interest** (a stock, flow or
computed variable; the first stock by default) is compared with the base run.
The Simulate panel's Sensitivity2All section shows the result as a tornado
graph under one of Vensim's five displays, rows ordered by the larger of their
two bars, with **Hide zeros** dropping constants the variable does not
depend on:

| Display | Definition over the saved points |
| --- | --- |
| Mean absolute deviation | mean of \|run − base\| |
| Sum of squares error | Σ (run − base)² |
| Difference in variance | var(run) − var(base) − mean(base), population variance (Vensim's definition) |
| Payoff percentage (integrated) | (Σ run / Σ base − 1) × 100 |
| Payoff percentage (calculated at FINAL TIME) | (run(FINAL) / base(FINAL) − 1) × 100 |

`src/lib/sensitivity.test.ts` pins all five against Vensim PLE 10.4's Tornado
graph for the deer course model (variable of interest `deer`), which they
match to Vensim's printed digits, and `src/lib/vensim-reference.test.ts` does
the same for Thu Flu (`INFECTED`). "Difference in variance" follows Vensim
exactly, including its − mean(base) term, so a constant with no effect shows a
bar of −mean(base) in that display rather than zero. A constant
whose value is 0 cannot be nudged by a percentage and appears with unchanged
runs; a perturbed run that fails shows its error in place of the bar. The
tornado is marked stale when the model or time bounds change after it was
computed. Sensitivity runs are not added to the six-run overlay and are not
exported.

`simulate(nodes, edges, settings, variation)` runs one labelled variation:
`{ parameterId, parameterValue }`, `{ delayId, delayValue }`, or `{ globalDelay }`.
`createSimulationRun` wraps a result with `runId`, `kind` (`base` /
`parameter` / `delay`), `changedVariable`, `value`, `modelRevision`,
`occurredAt` and `summaryMetrics` over the primary (first) stock:
`initial`, `final`, `min`, `max`, `peakTime`, `minTime`, `netChange`,
`overshoot` (legacy name: peak above the final sample, not necessarily a settled value), `turningPoints`
and `oscillating` (1 when the trajectory reverses at least twice by more than
2 % of its range). The Simulate panel overlays up to six runs with these
labels; `toSimulationRunSummary` produces the PRD `SimulationRunSummary`
for the guide (metrics only, never series or answer keys), and the route
normalises it again server-side.

New runs carry `simulationVersion: euler-v2`; summaries also include bounded
time settings and `overshootReference: final_sample`. An explicit `stockId`
can select the summarized stock. Callers may supply a public `targetValue` to
add `target` and `targetOvershoot`; no target is inferred from a hidden key.
Metrics use the saved samples, so coarse SAVEPER can miss an inter-sample peak.

The Studio only varies numeric constants, and only one input per run. A new
baseline is required after model revision or time-setting changes. The baseline
stays in the six-run overlay; labels include the revision. **Save graph (SVG)**
below the Simulate chart downloads `simulation-run.svg`, a standalone, human-viewable image
of the latest successful **Simulate** run. It includes full saved curves for the
selected chart variables (stocks by default), axes, units, a legend, the run
timestamp and model revision. It exports the full time range. Failed runs and
qualitative CLD replays preserve the last successful graph; slider and sensitivity
runs do not replace it. The export is disabled until a successful numeric run
exists and at least one plottable variable is selected. Run data and the saved
graph remain in memory until the project is closed; cloud study recording still
stores consented event metadata, not full run data. The domain JSON export helper
remains available for code consumers. Graph export is available under the chart,
alongside its hover, zoom, pan and legend controls; it is absent from the Studio menu.
This change introduces no database schema, collaboration operation, or task-key
changes. The simulator remains a pure TypeScript library usable from either
client or trusted server code; no legacy Go runtime or `.mdl` parser is added.

Compatibility change: `simulate()` and `simulateModel()` keep their signatures,
but now reject invalid time settings, use unclamped Euler accounting by default,
and use the corrected STEP/PULSE, near-zero division, and fixed-delay rules.
Existing model/operation schemas retain their meanings; exported run versions
identify the numerical semantics used to generate the output.

## Dimensional checks

Stocks declare the quantity they count (`rabbit`); a flow declares that
quantity per unit of time, entered as two fields — quantity and a time-unit
dropdown — and stored as `rabbit/day`. When a flow is created on a stock that
has units, its units are prefilled as `<stock units>/<model time unit>`; a
stock with no units is offered the quantity part of a connected flow's units.
A mismatch is a `units_invalid` error naming both elements and the expected
units, shown in the flow editor, the stock inspector and the Issues panel,
with a one-click "Use …" fix (`src/lib/unit-suggestions.ts`). Projects created
before time bounds existed infer the model time unit from their own units.

- Stock `kg` -> flow `kg/day`; stock `people` -> flow `people/year`.
- Use `dmnl` for dimensionless values; spelling is case-insensitive (`DMNL`, `Dmnl`, and `dMnL` also work). Surrounding whitespace is ignored. `DMNL/year` is equivalent to `1/year` for a fractional annual rate.
- Addition/subtraction require matching known dimensions. Products, quotients,
  powers, roots and time functions propagate dimensions. Exponents and
  logarithm arguments must be dimensionless (`TIME / TIME_STEP`, not `TIME`).
- Delay functions return their input's units; the delay time must be a time.
- Select a time unit under global simulation settings, or leave it inferred.
  Accepted: second, minute, hour, day, week, month, year, time.
- Kilograms and grams are never converted. Time units are scaled only at two
  places (see below); inside one equation all operands must share a time unit.
- Missing units produce incomplete-check warnings, preserving legacy models.
- The check follows Vensim PLE 10.4.0's Model > Units Check, pinned by
  `src/lib/dimensions.test.ts` against `__fixtures__/vensim/units-check-{1,2}.mdl`
  and Thu Flu:
  - A bare number takes its context's units in a sum or comparison
    (`Population + 5` is people) but is dimensionless in a product or quotient:
    `10 * (1 - Effect)` is dmnl, `Stock / 0.3` keeps the stock's units. Declare
    a named constant with units (`Normal contacts = 10`, contacts/month).
  - Unit names are exact apart from case: `Contact` is not `Contacts`, `Month`
    is not `Months`, `People` equals `people`. `1`, `dmnl` and `dimensionless`
    are dimensionless. Units may use `*`, `/`, integer `^` powers and
    parentheses (`people/(month*contact)`). For example, `dollar/(people*year)`
    means dollars per person per year: multiplying by `people` gives
    `dollar/year`, not `dollar`. Case and surrounding spaces do not affect this.
  - A lookup that reads a dimensioned input (`WITH LOOKUP(Time, …)`) is a
    warning, as in Vensim; it does not stop the run.
- Every equation is checked the way units are derived by hand: multiply and
  divide the inputs' units, then compare with the declared units. For Thu Flu,
  `Infection rate = SUSCEPTIBLE × Average contacts × Probability ×
  Transmission` gives people × contacts/month × dmnl × 1/contacts =
  people/month, and `INFECTED / Total Population` gives dmnl.
- Unit problems are handled as in Vensim, where Units Check lists errors but
  the model still simulates. A mismatch is a `units_invalid` warning, shown
  in the Issues panel, beside the element's units and in the run's model
  notes, and the run goes ahead: a flow whose units do not match its stock
  (stock units per time), operands that cannot be added or compared
  (`people + dollar`), an equation whose derived units differ from the
  declared units (“the equation works out to dmnl, but the units are
  People”), and a lookup reading a dimensioned input. Only units Kelger cannot
  read (`people//year`) or an unknown/mixed time unit block a run, because
  nothing can be checked or scaled. Missing units are a quiet warning (not
  listed in the Issues panel) so legacy models stay uncluttered.

### Time-unit scaling

When the project has a time unit (chosen at creation), an element declared
in another time unit is scaled into it where the engine reads it as time:

- a rate that changes a stock: `stock += rate × (len(model) / len(declared))^(−k) × dt`,
  where `k` is the time exponent of the rate's units (`units/month` in a yearly
  model → ×12; `kg/day^2` in a weekly model → ×49);
- a delay time given as a bare constant (`DELAY3(Orders, Delivery_delay)` with
  `Delivery delay` in months in a yearly model → ÷12). A compound delay
  expression is not scaled.

Lengths: second, minute, hour, day, week = 7 d, month = 365.25/12 d, year =
365.25 d (`TIME_UNIT_SECONDS`, `timeScaleFactor` in `src/lib/dimensions.ts`).
The stock/flow units rule compares after scaling, so `Sales` in `units/month`
still matches `Inventory` in `units` for a yearly model, and the Issues panel
shows a warning naming the factor. An equation that adds `units/month` to
`units/year` is a warning. A project with no chosen time unit scales nothing:
the checker then infers a unit only for comparison, reports mixed time units
as an error, and never claims a scaling factor. `STEP`/`PULSE`/`RAMP` times are
always in model time.

## The frozen inventory task (`inventory-v1`)

`src/lib/inventory-task-model.ts` and the importable `inventory-task.json`:

```text
Inventory       = INTEG(Deliveries − Sales, 100)                       units
Deliveries      = DELAY3(Order_rate, Delivery_delay)                   units/week
Sales           = MIN(Customer_demand, Inventory / TIME_STEP)          units/week
Order_rate      = MAX(0, Customer_demand + (Target_inventory − Inventory) / Inventory_adjustment_time)
Customer_demand = Base_demand + STEP(Demand_increase, 10)              units/week
Base_demand 10 · Demand_increase 5 · Target_inventory 100 · Inventory_adjustment_time 4 · Delivery_delay 3
Settings: INITIAL TIME 0, FINAL TIME 60, TIME STEP 0.25, SAVEPER 1, week
```

Approved study values: `Inventory adjustment time` ∈ {2, 4, 8} (sensitivity)
and `Delivery delay` ∈ {1, 3, 6} (delay analysis). Expected primary-stock
metrics (Euler, the automated test asserts the ordering, not these digits):

| Run | Min · time | Max · time | Overshoot | Oscillates |
| --- | ---: | ---: | ---: | --- |
| Delivery delay = 1 | 95.5 · 12 | 100 · 0 | 0 | no |
| Baseline (delay 3, adjust 4) | 87.7 · 14 | 102.7 · 23 | 2.6 | yes |
| Delivery delay = 6 | 78.2 · 17 | 113.5 · 30 | 9.2 | yes |
| Adjustment time = 2 | 88.7 · 13 | 107.8 · 20 | 7.0 | yes |
| Adjustment time = 8 | 87.0 · 14 | 100.1 · 37 | 0.05 | no |

## Importable acceptance tests

Import `sand-pile-functions.json` (STEP and lookup sand piles; initial time 0,
final time 24, time step 1, day) and check the stock levels:

| Time | Step sand pile (kg) | Lookup sand pile (kg) |
| --- | ---: | ---: |
| 0 | 0 | 0 |
| 5 | 50 | 40 |
| 10 | 150 | 120 |
| 24 | 430 | 260 |

Import `inventory-task.json`, set the task settings above, run, then run
**Delay to test = Delivery delay** at 6 and 1: the overlay must show the three
labelled runs with the metrics in the table.

Additional manual checks:

1. Change Step supply's units from `kg/day` to `people/day`: simulation must
   report a stock/flow unit mismatch. Restore `kg/day` afterward.
2. Change an equation to `10 / 0`: the Issues panel must show a division-by-zero
   error selecting that element.
3. Set `Delivery delay` to 0 and run: the run must be rejected naming
   `Deliveries` and its equation.
4. Export the model and reimport it: rate equations and units must survive.

## Reference cases

Compatibility is checked against hand-translated public reference models, not
Vensim internals: the SDX `test-models` teacup (Euler closed form, 0.125 step),
first-/third-order delay conservation and mean-lag checks, a DELAY FIXED shift,
and the Vensim function-reference definitions of STEP, RAMP, PULSE, PULSE TRAIN,
ZIDZ/XIDZ and WITH LOOKUP. Automated verification: `pnpm test
src/lib/sim-engine.test.ts src/lib/inventory-task-model.test.ts
src/lib/simulation-runs.test.ts src/lib/equation.test.ts`, then `pnpm typecheck`,
`pnpm lint` and the full `pnpm test`.

### Vensim PLE reference runs (course models)

`src/lib/vensim-reference.test.ts` replays the UTC2704 course models in
`src/lib/__fixtures__/vensim/` (`deer.mdl`, `recycler.mdl`, `population.mdl`)
through the engine and compares them with values read from Vensim PLE 10.4.0's
Table tool after simulating each model in Vensim with its own control
settings (Euler, SAVEPER = TIME STEP). The fixtures are read by
`src/lib/vensim-mdl-fixture.ts`, a test-only reader for the plain-text `.mdl`
subset those files use (INTEG, WITH LOOKUP, quoted names, `.Control`); it is
not a product import. Vensim prints six significant digits and integrates in
single precision, so short runs agree to about 5e-6 relative and the
25 600-step population run to about 5e-5. The same test checks that a slider
change (deer, `birth fraction` 0.6) reproduces Vensim's run of the edited
constant. The Vensim installation used had no builtin function library, so
`MIN` and `STEP` were run in Vensim as on-grid-equivalent lookups; the engine
runs the original equations. `thu-flu.mdl` (STEP, WITH LOOKUP on Time, two opposing flows between the same stocks) is
pinned against Vensim PLE for Simulate, a SyntheSim slider run (Recovery duration 0.82609)
and all Sensitivity2All displays on INFECTED; Vensim ran it with the STEP written as an
on-grid-equivalent lookup. `bank balance.mdl` (undefined `spending`) and
`test.mdl` (no equations) cannot run in either tool.

References: https://github.com/SDXorg/test-models,
https://vensim.com/documentation/ref_functions.html,
https://vensim.com/documentation/Models/FunctionExamples/. The limitations
above are intentional and must not be presented as full Vensim compatibility.

`src/lib/simulation-semantics.test.ts` adds translated cases from the public
[STEP](https://www.vensim.com/documentation/fn_step.html),
[PULSE](https://www.vensim.com/documentation/fn_pulse.html),
[XIDZ](https://www.vensim.com/documentation/fn_xidz.html), and
[DELAY FIXED](https://www.vensim.com/documentation/fn_delay_fixed.html)
definitions, plus regression cases for stock conservation, nested states,
mixed immediate/delayed references, invalid controls and targeted runtime errors.
These tests compare calculated outputs with explicit reference expectations;
they do not run Vensim or claim arbitrary-model compatibility.
