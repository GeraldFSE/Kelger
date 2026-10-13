# Kelger

Kelger is a collaborative causal-loop and stock-and-flow modelling tool for the UTC2704 user-experience pilot. See `PRD.md` for the current single-cohort UX study; older condition descriptions below are historical reference, not current access rules.

The product and linked InsForge project are called **Kelger**. Older storage keys, database/schema identifiers and migration filenames retain legacy identifiers for compatibility. Product-level realtime channels use the `kelger:` prefix. The rename does not migrate or delete project or chat data.

## Product surfaces

- `/` — public study overview and entry point.
- `/studio` — signed-in project list.
- `/studio/[sessionId]` — collaborative CLD/SFD editor, validation, simulation, sensitivity and delay comparisons.
- `/account` and `/account/analytics` — account settings and a read-only local activity summary.
- `/admin` and `/admin/analytics` — facilitator routing and study-readiness summaries.

## Study comparison

The same task, editor, collaboration, diagnostics (the live Issues panel), simulation controls, instructions, and time allowance are used in all conditions:

| Condition | AI access |
| --- | --- |
| `no_ai` | Control: no AI support. |
| `external_ai` | ChatGPT in a separate window; the pilot does not provide model files or screenshots. |
| `integrated_ai` | Model-aware, step-by-step guidance (next step → hint, one step per turn) grounded in the current graph, revision, structured diagnostics, recent changes, task stage, predictions, and simulation summaries. Relevant nodes and links are highlighted with a text tag, and each turn is traced locally for facilitator export. |

The study tests model quality, sensitivity and delay reasoning, error correction, transfer, cognitive load, usefulness, trust, and feasibility. It does not claim an outcome in advance or aim for complete Vensim parity.

The primary study unit is the team assignment. A shared project must not be counted as multiple independent model outcomes; individual post-tests remain individual-level evidence.

## Run locally

```bash
corepack enable
pnpm install
pnpm dev
```

Set `NEXT_PUBLIC_INSFORGE_URL` and `NEXT_PUBLIC_INSFORGE_ANON_KEY` in `.env.local` (see `.env.example`), then open [http://localhost:3000](http://localhost:3000), sign in, and create a project. InsForge is required: accounts and projects live there, and without those variables the sign-in page explains that no backend is configured. There is no browser-local account.

### Integrated AI provider

Copy `.env.example` to `.env.local`. The guide phrases through one of three server-side providers; `AI_PROVIDER=auto` picks OpenAI, then Gemini, whichever has a key, and otherwise Ollama (`AI_PROVIDER=openai|gemini|ollama` pins one):

- **OpenAI** — set `OPENAI_API_KEY` (default model `gpt-4o-mini`, configurable with `OPENAI_MODEL`).
- **Google Gemini** — set `GEMINI_API_KEY` (free tier at https://aistudio.google.com/apikey; default model `gemini-3.6-flash`, configurable with `GEMINI_MODEL`). Gemini 3.x models think before answering (about 50 s per reply by default), so the route sends `thinkingConfig.thinkingLevel=minimal` (`GEMINI_THINKING_LEVEL`; `none` omits it for models that reject the field); guide replies then take about 2 s, with occasional slow ones on the free tier. `gemini-2.5-flash` is no longer offered to new keys. Restart `pnpm dev` after editing `.env.local`. When the Guide shows the neutral "unavailable" card, the `pnpm dev` terminal prints the reason (`[guide] unavailable stage=provider detail=timeout provider=gemini/… status=429`), and **Export guide trace** in the studio menu records `failureStage` per turn.
- **Ollama (no key)** — leave both keys empty and run Ollama locally:

  ```bash
  brew install ollama          # or download the app from https://ollama.com/download
  brew services start ollama   # the desktop app starts the server itself
  ollama pull llama3.2:latest
  curl -s http://127.0.0.1:11434/api/tags   # should list llama3.2:latest
  ```

  `OLLAMA_MODEL` and `OLLAMA_BASE_URL` override the defaults. Replies on a full inventory model take 10–20 s with `llama3.2` on a laptop, so set `AI_TIMEOUT_MS=40000` (max 60000) in `.env.local`; at 20000 the longer ones time out. Most of that time is Ollama reading the prompt (system prompt + recent turns + model JSON), not writing the reply, so latency grows with model size and chat length; the route sends only the newest six turns and a compact JSON view, and keeps the weights loaded for 30 min. If replies suddenly take 40 s+, check the machine is not memory-starved (`uptime`, Activity Monitor) — an 8 GB Mac with a browser, editor and Ollama open will swap. `llama3.2` is small: a few replies trip the leak check and show the neutral "unavailable" card (no retry), and it repeats itself when there is nothing new to say; a larger model (`OLLAMA_MODEL=llama3.1:8b`), Gemini, or OpenAI gives better replies. See `docs/guide-samples.md` for recorded output.

On Gemini the guide delivers each reply through a `highlight_elements` tool call carrying the message, the element ids, and a short reason shown in the panel; OpenAI and Ollama return the same information as JSON. The route samples at temperature 0.3 (`GUIDE_TEMPERATURE` in `src/app/api/intervention/route.ts`) so follow-up replies vary instead of restating the last one; `pnpm eval` runs at 0 for repeatability and `GUIDE_EVAL_TEMPERATURE=0.3` mirrors production. Restart `pnpm dev` after changing `.env.local`. The browser calls only `/api/intervention`; the provider adapters in `src/lib/ai-provider.ts` and any key stay server-side. If the provider is unavailable or its response fails validation, the Studio shows a neutral unavailable error and supplies no hidden substitute AI message.

### Testing the guide by hand

1. Sign in at `/studio`, create a project, and add a few elements (wait a few seconds after edits before navigating; the local save is debounced).
2. In `/admin`, set the project's condition to **Integrated AI**; the editor header badge should change.
3. Use the **Issues** control in the editor header: it lists live diagnostics, and selecting one tags the element on the canvas.
4. Open the **Guide** tab and click **Ask for a step** — expect a guide turn pointing at something in your model, a `GUIDE` tag on the canvas, and the highlighted names listed with *Focus on canvas* / *Clear highlight*.
5. Type a follow-up ("what should I do next", "why does inventory keep rising") — the guide receives your recent messages, so replies build on the last one.
6. Ask a concept question ("what is a balancing loop?") and then ask for the answer outright — expect a next thing to check, never a written-out equation or a numbered list of steps (those are blocked and show the neutral "unavailable" card).
7. Run **Simulate** — the guide gets a turn about the result automatically.
8. Studio menu → **Export guide trace** downloads one JSON entry per turn (highlights, provider, model, outcome, `answerRequested`, `failureStage` when unavailable). Switching the project to **External AI** or **No AI** removes the Guide tab.

### Evaluating the guide prompt

`pnpm eval:dry` (offline smoke test) and `pnpm eval` (real provider) run 22 fixed learner situations through the same code path as `/api/intervention`, apply deterministic proxy checks (grounded, one step, valid highlights, addresses the top finding, …) plus an LLM-judge rubric, and write `evals/results/latest.md`. Re-run after any change to the system prompt, the leak guard, the diagnostics, or the model. See [evals/README.md](./evals/README.md) for how to read the report and where to look when a check fails.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

`pnpm test` runs Vitest over `src/**/*.test.ts` and `src/**/*.test.tsx`. Domain modules in `src/lib` (simulation, diagnostics, guide contract, prompt builder, leak check, trace, canvas centring, model files) are unit-tested directly without a browser; the guide route is covered end to end with a mocked provider. Integration tests in jsdom with Testing Library cover the cloud sync hook, the InsForge-only auth provider and sign-in page, the project loader, the TIME STEP field and the fixed-scale minimap, with only the InsForge network calls stubbed.

## Documentation

- [PRD.md](./PRD.md) — current requirements, task pack, study contracts, and delivery plan.
- [design.md](./design.md) — visual system and interaction rules.
- [AGENTS.md](./AGENTS.md) — repository conventions.
- [CLAUDE.md](./CLAUDE.md) — implementation context.
- [docs/architecture.md](./docs/architecture.md) — route and domain boundaries.
- [docs/persistence.md](./docs/persistence.md) — scalable project/node/edge persistence contract.
- [docs/collaboration.md](./docs/collaboration.md) — realtime and offline collaboration behavior.
- [docs/study-environments.md](./docs/study-environments.md) — research rationale and condition enforcement.
- [docs/guide-samples.md](./docs/guide-samples.md) — recorded guide replies from the MVP prompt against `llama3.2`.
- [evals/README.md](./evals/README.md) — automated guide prompt evaluation (`pnpm eval`).

## Technical direction

Next.js App Router, TypeScript, React Flow, shadcn/ui patterns, Tailwind CSS, and SVG-first graph rendering form the current frontend. InsForge is the planned backend for authenticated project persistence, collaboration, study assignments, and consented research events. The existing Go/Vite tree is migration reference material, not a required runtime for the web prototype.
