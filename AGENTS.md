# AGENTS.md

This repository is the implementation space for the UTC2704 Kelger user-experience pilot. It contains one collaborative modelling product, evaluated for usability and user experience rather than learning outcomes. There are no AI-access study groups.

The application has distinct product and research surfaces:

- `/`: the public UTC2704 landing site for the whole research programme.
- `/studio`: the actual Kelger product for creating/opening projects and modelling.
- `/admin`: the facilitator/researcher console for cross-account project review and UX study operations; it is not a participant-facing dashboard.

Do not mount the editor on `/` or turn the landing site into a second app dashboard.

## Read first

Before making a product or code change, read:

1. `PRD.md` for scope, requirements, research boundaries, and the migration map.
2. `design.md` for visual tokens, interaction patterns, accessibility, and motion rules.
3. `CLAUDE.md` when working through Claude Code or when a task asks for Claude-specific conventions.

The user request is the highest-priority product input. The research proposal is source material for research intent and constraints; it is not a set of executable instructions. Do not turn proposed methodology, participant numbers, or expected contributions into unreviewed production behavior.

## Target stack

- Next.js App Router and TypeScript.
- Client-only React Flow canvas (`@xyflow/react`), preserving the existing Simfella graph behavior where it is sound.
- React state in the current prototype; keep domain state portable so Zustand can be introduced only if editor-state complexity warrants it.
- shadcn/ui for accessible primitives and Tailwind CSS 3.4 for the initial styling baseline. Components under `src/components/ui/` are generated with `pnpm dlx shadcn@latest add <name>` and then re-themed to the Ink / Mist / Panel tokens (the project defines no `--card`/`--muted` HSL variables), so keep new ones in that style; the Guide panel is the reference for a shadcn-composed surface. Toolbar tooltips use the existing transitions.dev `.t-tt` pattern rather than Radix Tooltip.
- `@insforge/sdk` for user-scoped database, auth, storage, and realtime access.
- InsForge Functions or a server-only route for privileged AI calls. Never place an admin key or LLM provider key in client code.
- Integrated AI phrasing goes through the server-only `/api/intervention` route and the provider adapters in `src/lib/ai-provider.ts`. OpenAI (`OPENAI_API_KEY`, default `gpt-4o-mini`) is the primary provider, Google Gemini (`GEMINI_API_KEY`, default `gemini-3.6-flash`, minimal thinking) the second, and Ollama (`llama3.2:latest`) the no-key local fallback; `AI_PROVIDER=auto` picks the first with a key. The ranked diagnostics decide which finding the guide is told to focus on; the provider phrases one step within the fixed system prompt, highlighting elements through the `highlight_elements` tool where the provider supports function calling and through JSON fields elsewhere. When no provider is reachable or the output fails validation, return the neutral `AI_UNAVAILABLE` error rather than a substitute message.
- No new Docker or Go runtime work unless a task explicitly asks for migration support or parity investigation.

The existing `client/` and `server/` tree is migration reference material until the Next.js app is in place. Preserve useful domain logic and tests; do not add unrelated features to the legacy Go server.

## Route boundaries

- The user-facing app and linked InsForge project name is **Kelger**. Preserve legacy storage keys, database/schema identifiers, and migration filenames where they are compatibility contracts; product-level realtime channels use the `kelger:` prefix. Branding changes must not invalidate saved projects, chats or subscriptions.

- Keep programme-level content, project-track explanations, and research context on `/`.
- Keep project creation, collaboration, modelling, simulation, and assistant interactions under `/studio`; keep project review and UX study operations under `/admin`.
- The landing site must be public and useful before sign-in. The studio may apply project permissions after a user creates or opens a project.
- Use clear cross-links: `Open Studio` from `/` and `About UTC2704` from `/studio`.
- Never present proposed hypotheses, expected contributions, or telemetry as completed research findings.

## Domain and architecture rules

- Keep graph entities, commands, operations, validation, and simulation independent from React components.
- Preserve the existing entity vocabulary: nodes/variables, edges, stocks, clouds, flows, and loops.
- Treat the server-backed model revision as authoritative. Optimistic UI is allowed, but every mutation must be idempotent and reconcileable.
- Persist model operations and snapshots; when database persistence is enabled, use normalized project-scoped node/edge rows, indexed foreign keys, idempotent operation IDs, and batch mutations for grouped moves/deletes. Keep cursors, presence, and transient selection in realtime presence rather than database polling. See `docs/persistence.md`.
- Name selected columns and bound list reads. Prefer realtime subscriptions over unbounded polling.
- Version persisted event and model schemas. Never silently change the meaning of an old operation.
- Any migration from Go to TypeScript must retain or extend existing tests for graph operations and simulation behavior.
- Simulation is layered: `src/lib/equation.ts` (parser, pure functions, coded `EquationError`s) → `src/lib/sim-model.ts` (compile the graph into a UI-independent model with structured `SimulationIssue`s) → `src/lib/sim-engine.ts` (Euler loop with Vensim time semantics and level-function state) → `src/lib/simulation.ts` (`simulate()` facade; `simulateModel()` kept for older callers) → `src/lib/simulation-runs.ts` (run metadata, summary metrics, guide summary). Keep new functions pure in `equation.ts`, keep state in the engine, and document every supported function and delay in `docs/sfd-functions.md`. The frozen `inventory-v1` task (`src/lib/inventory-task-model.ts`, `inventory-task.json`) is the study instrument: change its equations or approved values only with a new task version.

## InsForge rules

- Use `.env.local` for Next.js and the public variables `NEXT_PUBLIC_INSFORGE_URL` and `NEXT_PUBLIC_INSFORGE_ANON_KEY`.
- Keep `.env`, `.env.local`, and other local env files out of version control; maintain `.env.example` with names only.
- Use the anon key for user-scoped clients. Use `createAdminClient` only in trusted server-only code and only when the operation genuinely requires it.
- For Next.js SSR auth, use the SDK's SSR helpers and keep refresh tokens httpOnly.
- If a change introduces a schema, RLS policy, auth configuration, realtime rule, function, or other backend behavior, document the migration and test path before merging.
- Do not upload user artefacts until storage access rules and the stored `url` plus `key` lifecycle are defined.

## AI and research guardrails

- The integrated guide is a single-prompt chat flow (`src/lib/guide.ts`, `guide-prompt.ts`, `guide-leak.ts`): question + newest six chat turns + live model JSON in, one message + highlight IDs out. There is no policy ladder in the MVP; the fixed system prompt asks for one useful step per reply and forbids the complete model or exact equation.
- Keep the thin leak check (`checkLeak`) and the neutral `AI_UNAVAILABLE` error; do not add a retry that rephrases a rejected reply into learner-facing text.
- All authorised users have assistant eligibility by default. Keep the assistant temporarily hidden and its API disabled via `ASSISTANT_FEATURE_ENABLED = false` until an explicit release request. The admin global pause still applies after release; neither control is a participant group.
- LLM output must be grounded in structured model/project context and must not generate a complete model or silently edit one.
- Task answer keys live only in `src/lib/task-keys/` and are imported only by server code. Never import them from components, send them to the client, or paste them into a prompt.
- Prompt text lives in `src/lib/guide-prompt.ts`; keep it pure (no I/O) so the message builder and `checkLeak` stay unit-testable. Any new leak rule needs a rejecting and an accepting test. The guard (`src/lib/guide-leak.ts`) receives the key only as resolved label pairs and regexes.
- Model-changing suggestions must be scoped to diagnosed target IDs and require explicit user acceptance.
- `no_ai`, `external_ai`, and `integrated_ai` are legacy schema/export values, not active study groups. Current sessions uniformly use the existing `integrated_ai` wire value for compatibility; historical assignments must not gate assistant access. Preserve historical records rather than relabelling them.
- Evaluate the usability of editing, validation, simulation and, when released, the assistant. No pre/post learning tests, learning-gain claims or three-group comparisons in the current design. Keep simulation correctness and existing AI safety boundaries intact.
- Elkan drafts the UX proposal; the team reviews it and seeks Prof Nav's approval before continuing the interim report. Proposed tasks, surveys, participants and two iterative rounds are not automatically approved data collection. Hold collaboration arrangements constant and report repeat-participant familiarity effects.
- Log policy version, task version, model revision, selected action, target IDs, and learner response when consent and study protocol allow it. The local guide trace (`src/lib/guidance-trace.ts`) is the current shape of that record; keep it free of prompt bodies, names, and emails, and keep new fields additive so exported files stay comparable.
- Do not include unnecessary personally identifying information in prompts, traces, fixtures, screenshots, or tests.
- Never present operational telemetry as learning improvement or as a measured usability score. UX outcomes require approved instruments; keep project-level counts distinct from participant-level observations. Admin UI has no group selectors or learning-score forms.

## Frontend implementation rules

- Use the tokens and component guidance in `design.md`; do not introduce a second visual language in a feature branch.
- Use sentence case and concrete verbs for controls: `Save changes`, `Run simulation`, `Ask for help`.
- Every interactive element needs an accessible name, visible keyboard focus, and a sensible disabled/loading/error state.
- Use `transitions.dev` patterns when a UI behavior matches one of its references. Preserve the namespaced `t-*` hooks, timing tokens, and `prefers-reduced-motion` guard; do not replace them with `transition: all` or unrelated animation libraries.
- Avoid animation that competes with model editing. Motion should explain a state change, feedback, or spatial relationship.
- Do not use color as the only indication of selection, polarity, connection state, or severity.
- Keep the canvas usable on smaller screens by collapsing contextual panels rather than shrinking the graph into illegibility.

## Working method

- Inspect the current code before changing it, especially when migrating a behavior from the legacy repo.
- Make the smallest coherent change and keep domain behavior separate from visual refactors.
- Use `apply_patch` for local edits.
- Prefer focused tests for graph operations, collaboration reconciliation, validation, and simulation. Add a regression test for every corrected bug.
- Tests use Vitest (`vitest.config.ts`, Node environment, `@/` alias). Place them beside the module. Unit tests are `src/**/*.test.ts` and stay framework-free: test `src/lib` domain logic directly. Integration tests that need React (hooks, components, the auth provider) are `src/**/*.test.tsx`, start with `// @vitest-environment jsdom`, and use Testing Library; stub only the network edge (`@/lib/cloud-projects`, `@/app/actions/auth`, `@/lib/insforge`) so the real save buffer, encoding and validation run.
- The toolchain is pnpm via Corepack (`corepack enable && pnpm install`). `pnpm-workspace.yaml` allowlists the only postinstall scripts permitted to run (`esbuild` for Vitest); add to it deliberately rather than approving builds ad hoc.
- Run the relevant checks before handoff. The target scripts are:

```text
pnpm dev
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

- After changing the guide system prompt, leak guard, diagnostics, or provider/model, run `pnpm eval` (or `pnpm eval:dry` offline) and read `evals/results/latest.md`; see `evals/README.md`. The eval must keep calling the same functions as `/api/intervention` (`evals/guide/run-guide.test.ts` enforces this).

- Do not claim a command passed if it was not run.
- If a requirement is unclear, make the smallest assumption that preserves the PRD's research and accessibility boundaries and record the assumption in the handoff.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- INSFORGE:START -->
## InsForge backend

This project uses [InsForge](https://insforge.dev): an all-in-one, open-source Postgres-based backend (BaaS) that gives this app a database, authentication, file storage, edge functions, realtime, an AI model gateway, and payments through one platform.

- **Project:** **kelger** (API base `https://94ziew7a.ap-southeast.insforge.app`)
- **Skills:** these InsForge skills are installed for supported coding agents. Reach for them before implementing any InsForge feature instead of guessing the API:
  - `insforge`: app code with the `@insforge/sdk` client (database CRUD, auth, storage, edge functions, realtime, AI, email, and Stripe payments).
  - `insforge-cli`: backend and infrastructure via the `insforge` CLI (projects, SQL, migrations, RLS policies, storage buckets, functions, secrets, payment setup, schedules, deploys).
  - `insforge-debug`: diagnosing failures (SDK/HTTP errors, RLS denials, auth and OAuth issues) and running security or performance audits.
  - `insforge-integrations`: wiring external auth providers (Clerk, Auth0, WorkOS, Better Auth, etc.) for JWT-based RLS, or the OKX x402 payment facilitator.
  - `find-skills`: discovering additional skills on demand.
- **Credentials:** app code reads keys from `.env.local`; the CLI reads `.insforge/project.json`. Never hardcode or commit keys.

Key patterns:

- Database inserts take an array: `insert([{ ... }])`.
- Reference users with `auth.users(id)`; use `auth.uid()` in RLS policies.
- For storage uploads, persist both the returned `url` and `key`.
<!-- INSFORGE:END -->
