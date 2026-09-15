# Mini Project 2: Haiphong HIV/AIDS SFD

Source: UTC1702B DOSSIER FOR JUSTIN.pdf, B.6, PDF pages 128-131. This is an educational reproduction of the assignment, not a calibrated epidemiological forecast or medical guidance.

## Import and run

Import `haiphong-hiv-sfd.json` using the studio's Import model JSON control. Import replaces the current model, so use a new project or export your current model first.

Set simulation start to **0**, end to **150**, and time step to **1**. Time units are **years**. These settings are not imported by the current JSON importer. The result is an Euler simulation with 150 steps, within the studio's 240-step limit. No extra global delay is needed.

## Stock-and-flow structure

The JSON contains 8 stocks, 16 physical flow connections, 16 editable annual fractions, and 4 boundary clouds. Flows are connections, not standalone flow nodes.

```text
Births --> General --> Vulnerable --> HIV undiscovered --> HIV discovered --> Pre ART
              |                           |                   |   ^            |
              +---- direct infection -----+                   |   +-- quitting-+
                                          |                   |                |
                                          +--> Untreated AIDS <+                v
                                                    | ----------------------> ART
                                                    |                          |
                                                    v                          +-- quitting --> HIV discovered
                                            Cumulative AIDS deaths
```

General, Pre ART, and ART each also have an other-cause death outflow to a cloud. Undiscovered HIV and discovered HIV each progress to untreated AIDS; untreated AIDS can enter ART. The diagram above summarizes the pathways; the imported model contains each individually named connection and equation.

Select a flow to inspect its equation. The parameter variables are placed in two rows below the stock structure. The studio does not support information arrows targeting a flow connection, so parameter dependencies are expressed directly in each flow equation rather than drawn as misleading stock-to-parameter arrows.

## Interpretation choices

- Initial values are preserved exactly: General 1,900,000; Vulnerable 754,000; Undiscovered 4,140; Discovered 1,160; Pre ART 540; ART 3,915; Untreated AIDS 1,280; Cumulative AIDS deaths 400.
- Treating these as disjoint stocks gives **2,665,035 living people initially**, inconsistent with the narrative's 1,900,000 total. This model preserves the task's explicit stock initializations. It does not silently subtract vulnerable or infected people from General.
- Births and general mortality use General population as their denominator, consistent with the task's General stock and birth/death flows. Other-cause mortality is included only for General, Pre ART, and ART; no unspecified mortality flows are invented for other compartments.
- Screening is stated as **0.02%**, converted to **0.0002**. Its time basis is not explicit in that sentence; it is interpreted as an annual fraction in this annual model. It is not changed to 2%.
- The single Vulnerable stock has two additive infection hazards: 0.0422 + 0.0425 per year. Vulnerability entry similarly uses 0.0056 + 0.0028 times General population.
- Untreated AIDS has two competing rates: ART entry = 0.1 times the stock, and AIDS mortality = 0.1 times the stock. Ten years is interpreted as the first-order mean time for the mortality process, not a fixed ten-year waiting period; treatment entry changes the total residence time.
- No cure, recovery, migration, or transmission-contact feedback is specified, so none is invented.

## Verified baseline

The actual studio importer accepted the file. The actual SFD engine completed 150 annual steps without errors or warnings. All stocks remained finite and nonnegative. At every step, the change in all stocks including cumulative AIDS deaths equalled births minus the three other-cause death outflows.

| Stock | Initial | Year 150, rounded |
| --- | ---: | ---: |
| General population | 1,900,000 | 2,540,276 |
| Vulnerable population | 754,000 | 246,294 |
| HIV undiscovered | 4,140 | 575,345 |
| HIV discovered without treatment | 1,160 | 101,013 |
| Pre ART | 540 | 38,165 |
| ART | 3,915 | 205,576 |
| Untreated AIDS | 1,280 | 174,918 |
| Cumulative AIDS deaths | 400 | 2,060,237 |

These are outputs of the supplied classroom assumptions, not predictions of Haiphong's future. A smaller time step is appropriate for a numerical convergence study, but running the full 150 years below 0.625 years per step requires increasing the studio's current 240-step limit.
