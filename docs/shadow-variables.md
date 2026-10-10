# Hidden (shadow) variables

Kelger's **Add hidden variable** tool (bottom toolbar, `<>` icon) is Vensim's
*shadow variable*: a grey `<Name>` copy of a stock or variable that already
exists, or of the built-in `Time`, placed elsewhere so its arrows stay short.
Thu Flu uses one: `<Time>` sits under *Policy 2* because Policy 2's lookup is
driven by Time.

## Behaviour (checked against Vensim PLE 10.4.0 with Thu Flu, 2026-10-10)

| Behaviour | Vensim PLE | Kelger |
|---|---|---|
| Picker | "Variable to add to sketch": name/pattern box, every variable listed case-insensitively, including ones already on the sketch | Same, plus a kind column |
| Built-ins in the picker | Time, TIME STEP, INITIAL TIME, FINAL TIME, SAVEPER | Same |
| Flows in the picker | Listed (Infection rate, Recovery rate) | Not offered: Kelger draws no arrows from a flow |
| Look | Grey, regular weight, `<Name>`, no box | Same |
| Arrow into a shadow | Refused (no arrow drawn) | Refused, with a message |
| Arrow from a shadow that repeats an existing connection | "This connection already exists. Do you want to remove the old arrow?" Yes / No / Cancel | Same three choices; Yes removes the old arrow |
| Polarity after Yes | Not carried over | Not carried over |
| Delete the original | "Delete Action": delete variables, shadows and arrows / leave shadows (greyed out) / remove from view only / Cancel | Deletes the variable, its shadows and arrows (the first option) |
| Undo after delete | One undo restores variable, shadow and arrows | Same |
| Double-click a shadow | Selects it; the original becomes the workbench variable | Selects the original and centres on it |
| Loop through a shadow | Loops tool still lists Recovery rate → INFECTED → Recovery rate when the arrow comes only from `<INFECTED>` | Same (loop markers, cycle errors and causes use the original) |

Kelger has no "remove from this view but keep in the model" option: its
diagram is the model, so there is nowhere else for the variable to live.

Not checked in Vensim: renaming the original (Kelger: shadows follow, since
they show the original's current name) and SyntheSim on shadows (Thu Flu
uses STEP, which this Vensim PLE install cannot run, so SyntheSim showed no
sliders). Kelger shows no slider or sparkline on a shadow.

Simulation, units checks and slider mode ignore shadows: a model runs the
same with or without them. Issues: an arrow into a shadow, or a shadow whose
original is gone (from an import or a concurrent edit), is an error; an
unconnected shadow is a note.

## Storage

Nodes have kind `shadow` and `shadowOf` (the original's id, or one of
`__time__`, `__time_step__`, `__initial_time__`, `__final_time__`,
`__saveper__`). Model files, realtime operations and the guide carry the
field. Cloud projects need `migrations/20261010120000_shadow-variables.sql`,
which adds `shadow` to the `studio_nodes` kind check; until it is applied, a
cloud save of a shadow is rejected by the database. Local projects need
nothing.
