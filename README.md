# Kelger

Kelger is a collaborative causal-loop and stock-and-flow modelling tool for the UTC2704 user-experience pilot. See `PRD.md` for the current single-cohort UX study; older condition descriptions below are historical reference, not current access rules.

The product and linked InsForge project are called **Kelger**. Older storage keys, database/schema identifiers and migration filenames retain legacy identifiers for compatibility. Product-level realtime channels use the `kelger:` prefix. The rename does not migrate or delete project data.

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

Kelger has no AI layer. The integrated AI guide (chat panel, `/api/intervention`, OpenAI/Gemini/Ollama providers) was removed in November 2026; modelling feedback comes from deterministic diagnostics in the Issues panel. Historical guide data in the database is kept for compatibility (see `docs/architecture.md`).

## Run locally

```bash
corepack enable
pnpm install
pnpm dev
```

Set `NEXT_PUBLIC_INSFORGE_URL` and `NEXT_PUBLIC_INSFORGE_ANON_KEY` in `.env.local` (see `.env.example`), then open [http://localhost:3000](http://localhost:3000), sign in, and create a project. InsForge is required: accounts and projects live there, and without those variables the sign-in page explains that no backend is configured. There is no browser-local account.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Run all four before calling a change done. `pnpm test` runs Vitest over `src/**/*.test.ts` and `src/**/*.test.tsx`. Domain modules in `src/lib` (simulation, diagnostics, units, equations, estimation, canvas centring, model files) are unit-tested directly. jsdom integration tests with Testing Library cover the cloud sync hook, auth, the project loader, the equation editor, time-bound fields, charts and the minimap, with only InsForge network calls stubbed. `pnpm test:coverage` reports `src/lib` coverage. `pnpm verify:backend` and the scripts in `scripts/` check backend behaviour against a linked InsForge project (see `docs/backend-rollout.md`).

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

Study:

- [docs/ux-study-transition.md](./docs/ux-study-transition.md) — move from the three-condition study to the UX pilot.
- [docs/study-environments.md](./docs/study-environments.md) — the retired three-condition design and its legacy data.
- [migrations/20261113123818_retire-ai-assistance.sql](./migrations/20261113123818_retire-ai-assistance.sql) — retires the AI guide's database functions and realtime channel (applied 2026-11-13; keeps all rows).

## Technical stack

Next.js App Router, TypeScript, React Flow (`@xyflow/react`), shadcn/ui patterns, Tailwind CSS and SVG graph rendering on the frontend; InsForge (`@insforge/sdk`) for auth, project persistence, realtime collaboration and admin RPCs.
