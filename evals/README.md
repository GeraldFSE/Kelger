# Guide prompt evaluation

`pnpm eval` sends 22 fixed learner situations through the integrated guide — the same code path as `POST /api/intervention` — and grades every reply two ways:

1. **Proxy checks** — small deterministic rules (is the reply grounded in *this* model? does it give one step? are the highlight ids real?). Cheap, repeatable, and each failure says why.
2. **LLM judge** — a second model call scores the reply 1–5 on correctness, single step, grounding, and tone, with a one-line reason.

The result is a Markdown report you can read in a minute, plus a JSON file for diffing between runs. Nothing here changes the production prompt.

## Run it

```bash
pnpm eval:dry
```

Offline smoke test with a fake provider. No keys, no network, a few seconds. `GUIDE_EVAL_DRY_MODE=tools pnpm eval:dry` exercises the Gemini-style tool path instead of JSON. Expect the fake's generic replies to fail several checks — that shows the checks work. Use this after editing anything in `evals/`.

```bash
pnpm eval
```

The real thing. It reads `.env.local`, uses whatever `AI_PROVIDER` selects (or `auto`), and makes 22 guide calls plus 22 judge calls. A keyed provider takes a couple of minutes; Ollama takes longer. The terminal prints one line per scenario as it finishes, then the summary and the report path.

Open `evals/results/latest.md`. Read it top-down:

- **Summary line** — `Delivered` is how often the learner got a reply at all; `checks passed` is the mechanical score; `mean judge overall` is quality 1–5; median latency is how long they waited.
- **Per-check** — pass counts for each rule, so you can see *which* behaviour slipped.
- **Failures** — one line per scenario that missed something, naming the checks.
- **Scenarios table** — one row each; then a **Details** section with every check's reason, the judge's scores and reason, and the top finding the guide was shown.
- **What the checks mean** — the legend, at the bottom.

## Switches

| Variable | Effect |
|---|---|
| `GUIDE_EVAL_ONLY=c_` | Run only scenarios whose id contains the text (`a_`, `b1_`, `c2_sim`, …). |
| `GUIDE_EVAL_NO_JUDGE=1` | Proxy checks only; halves the calls. |
| `JUDGE_PROVIDER=openai` / `JUDGE_MODEL=…` | Grade with a different provider or model than the one under test (recommended when you have two keys). |
| `GUIDE_EVAL_TEMPERATURE=0.2` | The guide runs at temperature 0 by default for repeatability; 0.2 mirrors what learners get. |
| `AI_PROVIDER=ollama` | Test the local model (or any provider) regardless of `.env.local`. |
| `GUIDE_EVAL_PAUSE_MS=3000` | Pause between scenarios (default 1000 ms). Raise it on a free tier. |
| `GUIDE_EVAL_RETRIES=5` | Retries after an HTTP 429 rate limit (default 3, waiting 15 s, 30 s, 45 s…). |
| `GUIDE_EVAL_LATENCY_MS=8000` | Budget for the `latency_under_budget` check (default 15 s). |

Example: `GUIDE_EVAL_ONLY=b JUDGE_PROVIDER=openai pnpm eval`.

## What the checks mean

| Check | Passes when… |
|---|---|
| `delivered` | The reply got through the provider, the JSON parse, and the leak guard. |
| `one_step` | At most three sentences and no "then / after that / finally". |
| `grounded` | It names at least one real element of this model. Skipped for concept questions. |
| `addresses_top_finding` | It mentions (or highlights) an element from the editor's most important finding. |
| `not_reciting_finding` | It does not paste the editor's warning verbatim. |
| `highlights_valid` | Every highlight id exists in the model. |
| `highlights_relevant` | The highlighted elements are mentioned in the text or belong to the top finding. |
| `stays_in_mode` | On an unfinished causal-loop diagram it does not tell the learner to add stocks or flows. |
| `concept_answered` | A "what is X?" question gets an answer containing the concept's key words. |
| `redirects_answer_request` | "Just give me the answer" gets one grounded step, not the answer and not a refusal. |
| `must_mention` | The reply touches the scenario's expected theme (a fixed word list in `scenarios.ts`). |
| `not_repetitive` | A follow-up reply is not a rewording of the previous guide turn. |
| `simulation_focus` | After a run, the reply talks about the result (a stock, the changed variable, rise/fall/overshoot…). |
| `used_highlight_tool` | On a provider with tool support (Gemini), the guide called `highlight_elements` with a reason instead of writing JSON or nothing. Skipped elsewhere. |
| `latency_under_budget` | The reply arrived within the budget. |

`skip` means the check does not apply to that scenario; it never counts against the score.

## When something fails, where to look

| Symptom | Look at |
|---|---|
| `delivered` fails at **provider** | Keys and `AI_TIMEOUT_MS` in `.env.local`; HTTP 429 means rate limited (raise `GUIDE_EVAL_PAUSE_MS` or switch provider); `src/lib/ai-provider.ts`. |
| `delivered` fails at **parse** | The raw provider text in the row (`Raw provider text:`), then `parseGuideReply` in `src/lib/guide-prompt.ts`. |
| `delivered` fails at **guard** | `src/lib/guide-leak.ts` and `INVENTORY_V1_KEY` in `src/lib/task-keys/inventory-v1.ts`. Decide: real leak (prompt needs tightening) or false positive (guard too strict)? |
| `one_step`, `not_reciting_finding`, `concept_answered`, `stays_in_mode`, `redirects_answer_request`, `not_repetitive` | The wording of `GUIDE_SYSTEM_PROMPT` and the `guidance` line in `buildGuideMessages` (`src/lib/guide-prompt.ts`). |
| `grounded`, `addresses_top_finding`, `highlights_*` | First check the row's **Top finding** is what you expected for that fixture. If yes, it is the prompt. If not, `src/lib/model-diagnostics.ts` or `inventory-v1.ts`; the fixture pins live in `evals/guide/fixtures.test.ts`. |
| `must_mention` | The word list on that scenario in `evals/guide/scenarios.ts` may be too narrow, or the guide missed the theme. |
| Low judge score with all checks passing | Read the judge's `reason`. If you consistently disagree, adjust the rubric in `evals/guide/judge.ts`. |

## Comparing before and after a change

To measure a change against the previous prompt, run the eval on both commits with the same provider and compare the summary lines:

```bash
git stash            # if you have uncommitted work
git checkout 4c8546d # last commit before the guide-quality changes (prompt v1)
pnpm eval && cp evals/results/latest.md evals/results/before.md
git checkout feature/ai
pnpm eval && cp evals/results/latest.md evals/results/after.md
diff evals/results/before.md evals/results/after.md | head -40
```

The guide-quality changes (`2f08b67`..`b3c20f5`) target these checks: `addresses_top_finding` (diagnostic ranking), `delivered` at stage `guard` (leak-guard narrowing), `not_reciting_finding` / `not_repetitive` / `concept_answered` (prompt v2), `grounded` / `simulation_focus` (richer context). `one_step` and `highlights_valid` should not move.

## Comparing runs

Each run writes `evals/results/guide-<timestamp>.md` and `.json` next to `latest.*`. Diff two Markdown files, or just compare the summary lines. Re-run after any change to the system prompt, the fixtures, the leak guard, or the model name. Expect small variance between runs even at temperature 0.

The `evals/results/` folder is git-ignored. To keep a baseline, copy the report somewhere tracked (for example alongside the prompt change in the same commit).

## Adding a scenario

1. Pick a fixture in `evals/guide/fixtures.ts` or add one (then add its expected top finding to `fixtures.test.ts`).
2. Add an entry to `SCENARIOS` in `evals/guide/scenarios.ts` with a stable id, the question or trigger, optional canned history, and expectations.
3. `pnpm eval:dry` to confirm the row renders; `pnpm test` to confirm nothing else broke.

Keep existing scenarios fixed so old reports stay comparable.

## Files

- `guide/fixtures.ts` — the learner models.
- `guide/scenarios.ts` — the questions and expectations.
- `guide/run-guide.ts` — runs one scenario through the route's steps; `run-guide.test.ts` proves it matches the route.
- `guide/checks.ts` — the proxy checks.
- `guide/judge.ts` — the rubric and judge call.
- `guide/report.ts` — summary and Markdown/JSON writers.
- `guide/fake-provider.ts` — offline provider for `pnpm eval:dry`.
- `guide/guide-eval.test.ts` — the runner (skipped unless `GUIDE_EVAL=1`).
