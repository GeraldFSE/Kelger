# Kelger

Kelger is a collaborative causal-loop and stock-and-flow modelling tool for the UTC2704 user-experience pilot. See `PRD.md` for the current single-cohort UX study; older condition descriptions below are historical reference, not current access rules.

The product and linked InsForge project are called **Kelger**. Older storage keys, database/schema identifiers and migration filenames retain legacy identifiers for compatibility. Product-level realtime channels use the `kelger:` prefix. The rename does not migrate or delete project or chat data.

## Product surfaces

- `/` — public overview of the UTC2704 UX pilot and entry point into the Studio.
- `/sign-in`, `/reset-password` — InsForge email/password account access.
- `/studio` — signed-in project list (create, open, delete your projects).
- `/studio/[sessionId]` — collaborative CLD/SFD editor with diagnostics, simulation, sensitivity and parameter estimation.
- `/account` — display name, avatar, cursor colour and password reset (`/profile` redirects here).
- `/admin` — admin-only project/account review and pooled operational counts. `/admin/analytics` and `/account/analytics` redirect admins here and everyone else to `/studio`.

New to the Studio? Start with the [user guide](./docs/user-guide.md).

## Study scope

The pilot is a single-cohort usability study: can participants complete modelling workflows, where do they get stuck, and how do they describe the experience? There are no AI-access groups, random assignment or learning-gain tests. Everyone uses the same released feature set within a round. The methodology is a draft awaiting supervisor approval; see `PRD.md` and `docs/ux-study-transition.md`. Legacy condition values (`no_ai`, `external_ai`, `integrated_ai`) remain only for storage and export compatibility.

The integrated assistant is built but hidden: `ASSISTANT_FEATURE_ENABLED` in `src/lib/product-features.ts` is `false` until an explicit release request. Saved chats are kept.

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

The assistant is off in every build until it is released. To try it locally, temporarily set `ASSISTANT_FEATURE_ENABLED = true` in `src/lib/product-features.ts` (do not commit that change), configure a provider above, and restart `pnpm dev`.

1. Sign in at `/studio`, create a project, and add a few elements.
2. Use the **Issues** control in the editor header: it lists live diagnostics, and selecting one tags the element on the canvas.
3. Open the **Assistant** panel and press **Next step** (or type a question) — expect a reply pointing at something in your model and a monochrome halo on the highlighted elements.
4. Type a follow-up ("what should I do next", "why does inventory keep rising") — the guide receives your newest six messages, so replies build on the last one.
5. Ask a concept question ("what is a balancing loop?") and then ask for the answer outright — expect a next thing to check, never a written-out equation or a numbered list of steps (those are blocked and show the neutral "unavailable" card).
6. Run **Simulate** — the guide gets a turn about the result automatically.
7. Studio menu → **Export assistant trace** downloads one JSON entry per turn (highlights, provider, model, outcome, `failureStage` when unavailable).

### Evaluating the guide prompt

`pnpm eval:dry` (offline smoke test) and `pnpm eval` (real provider) run 22 fixed learner situations through the same code path as `/api/intervention`, apply deterministic proxy checks (grounded, one step, valid highlights, addresses the top finding, …) plus an LLM-judge rubric, and write `evals/results/latest.md`. Re-run after any change to the system prompt, the leak guard, the diagnostics, or the model. See [evals/README.md](./evals/README.md) for how to read the report and where to look when a check fails.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Run all four before calling a change done. `pnpm test` runs Vitest over `src/**/*.test.ts` and `src/**/*.test.tsx`. Domain modules in `src/lib` (simulation, diagnostics, units, equations, guide contract, prompt builder, leak check, trace, canvas centring, model files) are unit-tested directly; the guide route is covered end to end with a mocked provider. jsdom integration tests with Testing Library cover the cloud sync hook, auth, the project loader, the equation editor, time-bound fields, charts and the minimap, with only InsForge network calls stubbed. `pnpm test:coverage` reports `src/lib` coverage. `pnpm verify:backend` and the scripts in `scripts/` check backend behaviour against a linked InsForge project (see `docs/backend-rollout.md`).

Database changes live in `migrations/` and are applied with the InsForge CLI; see `docs/backend-rollout.md` and `docs/persistence.md` before writing one.

## Documentation

Start here:

- [docs/user-guide.md](./docs/user-guide.md) — how to use the Studio (draft, pending team review).
- [PRD.md](./PRD.md) — current requirements, study scope and delivery plan.
- [design.md](./design.md) — visual system and interaction rules.
- [AGENTS.md](./AGENTS.md) and [CLAUDE.md](./CLAUDE.md) — repository conventions and implementation context.

Modelling and simulation:

- [docs/sfd-functions.md](./docs/sfd-functions.md) — simulation semantics: time controls, equations, functions, delays, units, issue codes.
- [docs/shadow-variables.md](./docs/shadow-variables.md) — hidden (shadow) variables.
- [docs/parameter-estimation.md](./docs/parameter-estimation.md) — the Estimate workflow.

Architecture and backend:

- [docs/architecture.md](./docs/architecture.md) — route and domain boundaries.
- [docs/persistence.md](./docs/persistence.md) — project/node/edge persistence contract.
- [docs/collaboration.md](./docs/collaboration.md) — realtime collaboration and presence.
- [docs/multi-device-sync.md](./docs/multi-device-sync.md) — reconnect and catch-up across devices.
- [docs/model-edit-performance.md](./docs/model-edit-performance.md) and [docs/model-patch-save-fix.md](./docs/model-patch-save-fix.md) — edit and save performance notes.
- [docs/backend-rollout.md](./docs/backend-rollout.md) — InsForge setup, migrations, admin access and security.
- [docs/flow-import-migration.md](./docs/flow-import-migration.md) — arrows-from-flows migration.
- [docs/project-deletion.md](./docs/project-deletion.md) — what deleting a project removes.
- [docs/account-flow-testing.md](./docs/account-flow-testing.md) — account flow test notes.

Study and assistant:

- [docs/ux-study-transition.md](./docs/ux-study-transition.md) — move from the three-condition study to the UX pilot.
- [docs/study-environments.md](./docs/study-environments.md) — guide design and historical condition notes.
- [docs/assistance-access.md](./docs/assistance-access.md) and [docs/assistant-history.md](./docs/assistant-history.md) — assistant availability and saved chats.
- [docs/guide-samples.md](./docs/guide-samples.md) — recorded guide replies.
- [evals/README.md](./evals/README.md) — automated guide prompt evaluation (`pnpm eval`).

## Technical stack

Next.js App Router, TypeScript, React Flow (`@xyflow/react`), shadcn/ui patterns, Tailwind CSS and SVG graph rendering on the frontend; InsForge (`@insforge/sdk`) for auth, project persistence, realtime collaboration and admin RPCs.
