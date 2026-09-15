# SFD equations, units and a repeatable test

## Enter equations

Click a flow arrow and edit its **Rate equation** and **Units**. On a variable,
use the inspector's **Variable equation** and **Units**. Stocks have an initial
level and units; the connected rates determine accumulation. Names containing
spaces are referenced with underscores. Equations and unit strings are included
in JSON export/import. Dependencies are resolved from equations, including
references to flow equations, rather than from the order of nodes in the file.

## Supported functions

| Function | Meaning |
| --- | --- |
| `STEP(height, start)` | Zero before start, then height. |
| `PULSE(start, duration)` | One during `[start, start + duration)`, otherwise zero. Multiply by a rate. |
| `RAMP(slope, start, end)` | Linear increase from start, holds at end; end <= start means no end. One/two-argument forms remain supported. |
| `IF(condition, yes, no)` | Evaluates only the chosen branch. `IF THEN ELSE(...)` and `IF_THEN_ELSE(...)` are aliases. |
| `WITH LOOKUP(TIME, ((0,0), (5,20), (10,10)))` | Linearly interpolates literal coordinate pairs, holds the first/last value outside the range. |
| `LOOKUP(TIME, 0, 5, 10, 0, 20, 10)` | Same lookup in the existing format: input, all x values, then all y values. |
| `MIN`, `MAX`, `ABS`, `SQRT`, `LN`, `LOG`, `EXP`, `SIN`, `COS`, `TAN` | Numeric functions (`LOG` remains a natural logarithm alias). |

Functions are case-insensitive. Builtins: `TIME`, `DT`, `TIME_STEP` / `TIME STEP`.
Operators: `+ - * / ^ < > <= >= = <>`, plus `==` and `!=` aliases. Powers are
right-associative; `-2^2` is -4. Unsupported syntax is rejected, not executed.

This is a supported subset, not Vensim file/function parity. No named graphical
lookup editor, lookup-axis metadata, array/subscript dimensions, stateful
`SMOOTH`/`DELAY FIXED`, stochastic functions, or automatic unit conversions.
WITH LOOKUP currently accepts a simple input expression without a comma and
literal numeric pairs. For complex inputs, put the input in a named variable.
STEP/PULSE boundaries use the actual sampled time, not Vensim's half-time-step
test convention. Align start and duration with the Euler grid; narrower pulses
can be missed. Use a smaller time step to test numerical convergence.

## Dimensional checks

- Stock `kg` -> flow `kg/day`; stock `people` -> flow `people/year`.
- Use `dmnl` for dimensionless values; `1/year` for a fractional annual rate.
- Addition/subtraction require matching known dimensions. Products, quotients,
  powers, roots and time functions propagate dimensions.
- Select a time unit under global simulation settings, or leave it inferred.
- Do not mix years and days, or kg and grams: conversions are not automatic.
- Missing units produce incomplete-check warnings, preserving legacy models.
- Bare numeric literals take contextual units. For stronger auditing, declare
  named parameters with units; a passing check cannot validate unlabelled data.
- Unit errors block SFD runs and carry affected node/edge IDs in diagnostics.

## Importable acceptance test

Import `sand-pile-functions.json` through the Studio model import control. The
file contains two separate sand piles with their own inflows. Click Simulate.
Use initial time 0, final time 24, time step 1, and inferred units (day).

| Time | Step sand pile (kg) | Lookup sand pile (kg) |
| --- | ---: | ---: |
| 0 | 0 | 0 |
| 5 | 50 | 40 |
| 10 | 150 | 120 |
| 24 | 430 | 260 |

These are Euler results at step 1. STEP raises the inflow at day 5, so its first
effect on the accumulated stock appears at day 6. Inspect each stock series in
the results chart. The automated test checks both series independently.

Additional tests:

1. Change Step supply's units from `kg/day` to `people/day`: simulation must
   report a stock/flow unit mismatch. Restore `kg/day` afterward.
2. Change its equation to `10 * PULSE(5, 1)`: the step pile ends at 10 kg.
3. Change its equation to `RAMP(2, 3, 8)`: the rate is 0 before day 3, rises to
   10 kg/day at day 8, then remains 10 kg/day.
4. Change a lookup to duplicate x coordinates: simulation must reject it.
5. Use `IF(TIME = 0, 0, 1/TIME)` in a variable with units `1/day`: time 0 must
   evaluate to 0 without division by zero.
6. Export the model and reimport it: rate equations and units must survive.

Automated verification: `pnpm test src/lib/equation.test.ts`, `pnpm typecheck`,
`pnpm lint`, then the full `pnpm test` suite.

Reference semantics consulted: Vensim's STEP, WITH LOOKUP and Using Lookups
documentation, https://www.vensim.com/documentation/fn_step.html,
https://www.vensim.com/documentation/fn_with_lookup.html,
https://www.vensim.com/documentation/22820.html. The compatibility limitations
above are intentional and must not be presented as full Vensim compatibility.
