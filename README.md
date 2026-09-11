# Nodal

Nodal is the Simfella Learning Studio: a collaborative causal-loop and stock-and-flow modelling tool for a single three-person pilot study. It is designed to test whether model-aware AI integration adds value during Systems Thinking and System Dynamics work.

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

Open [http://localhost:3000](http://localhost:3000), sign in, and create a project. Without InsForge, the prototype uses a browser-local email/password account and same-origin collaboration. This is a development access gate, not production authentication.

For integrated AI, set `OPENAI_API_KEY` in `.env.local` (default model `gpt-4o-mini`, configurable with `OPENAI_MODEL`). Without a key, `AI_PROVIDER=auto` falls back to a local Ollama instance (`llama3.2:latest`, configurable with `OLLAMA_MODEL` and `OLLAMA_BASE_URL`). The browser calls only `/api/intervention`; the provider adapters in `src/lib/ai-provider.ts` and the key stay server-side. If the provider is unavailable or its response fails validation, the Studio shows a neutral unavailable error and supplies no hidden substitute AI message. See `.env.example` for every variable.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

`pnpm test` runs Vitest over `src/**/*.test.ts`; domain modules in `src/lib` (simulation, intervention policy, diagnostics) are tested directly without a browser.

## Documentation

- [PRD.md](./PRD.md) — current requirements, task pack, study contracts, and delivery plan.
- [design.md](./design.md) — visual system and interaction rules.
- [AGENTS.md](./AGENTS.md) — repository conventions.
- [CLAUDE.md](./CLAUDE.md) — implementation context.
- [docs/architecture.md](./docs/architecture.md) — route and domain boundaries.
- [docs/persistence.md](./docs/persistence.md) — scalable project/node/edge persistence contract.
- [docs/collaboration.md](./docs/collaboration.md) — realtime and offline collaboration behavior.
- [docs/study-environments.md](./docs/study-environments.md) — research rationale and condition enforcement.

## Technical direction

Next.js App Router, TypeScript, React Flow, shadcn/ui patterns, Tailwind CSS, and SVG-first graph rendering form the current frontend. InsForge is the planned backend for authenticated project persistence, collaboration, study assignments, and consented research events. The existing Go/Vite tree is migration reference material, not a required runtime for the web prototype.
