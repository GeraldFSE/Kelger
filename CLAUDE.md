# Claude Code project guidance

Start with `AGENTS.md`, then read the relevant sections of `PRD.md` and `design.md`. These files describe the shared project contract for the collaborative Vensim-style modelling work.

## Mission

The app is named **Kelger**. Use that name in UI, metadata and exports. Retain legacy storage keys, realtime channels and backend identifiers so saved projects remain compatible.

Build a clear UTC2704 experience: a public landing site at `/` that explains the UX pilot, a calm, dependable Studio at `/studio` for constructing CLDs and SFDs, and an admin console at `/admin` for reviewing projects and UX study operations. There are no AI-access groups or learning-outcome comparisons.

The landing site is narrative and public. The Studio is the learner product. `/account` holds learner identity and presence settings; there is no learner analytics page. The admin console at `/admin` is the separate research-operations surface and absorbs the old analytics routes, which now redirect there. Keep their layouts, loading behavior, and responsibilities distinct even though they share brand tokens and navigation. The signed-in avatar is the single global account menu; avoid duplicate top-level account links.

The revised PRD supersedes the old three-condition proposal. Elkan drafts the UX research question, motivation, methodology and budget; the team reviews it for Prof Nav's approval before continuing the interim report. Proposed surveys, task timing, participants and two rounds are not permission to add unreviewed collection or claims.

## Claude task loop

1. Inspect the current tree and identify whether the task belongs to `/`, `/studio`, or the legacy Vite/Go reference.
2. Read the applicable PRD requirements and design tokens before choosing an implementation.
3. Preserve existing graph semantics and simulation behavior unless the task explicitly changes them. Simulation semantics (time controls, INTEG, functions, delays, issue codes, run metrics) are specified in `docs/sfd-functions.md`; extend that page with any engine change and keep `src/lib/inventory-task-model.ts` frozen unless a new task version is requested.
4. Keep UI, domain logic and persistence boundaries separate.
5. Implement the smallest coherent change with accessible states and useful errors.
6. Add or update focused tests, then run the relevant lint, type, test, and build checks.
7. Summarize assumptions, migration impact, and any unverified hosting or InsForge behavior.

## Stack conventions

The target is Next.js App Router + TypeScript, React Flow (`@xyflow/react`), shadcn/ui, Tailwind CSS 3.4, and `@insforge/sdk`. The current prototype uses React state; introduce Zustand only if editor-state complexity warrants it. The existing Vite/Go canvas is migration reference material. Do not introduce Docker or a new Go service for ordinary feature work.

Use the InsForge public variables in Next.js:

```text
NEXT_PUBLIC_INSFORGE_URL
NEXT_PUBLIC_INSFORGE_ANON_KEY
```

Use the SDK's SSR helpers for auth flows, and keep privileged clients and any third-party keys server-only. Realtime should carry accepted operations and ephemeral presence; the database should carry normalized project/node/edge rows, versioned checkpoints, and append-only operations or research events. Follow `docs/persistence.md` for idempotent node/arrow CRUD, indexes, batch deletes, and the offline migration boundary.

## Feedback and research boundaries

Kelger has no AI layer. The integrated AI guide — chat panel, `Next step`, `/api/intervention`, OpenAI/Gemini/Ollama provider adapters, `checkLeak`, server-only task answer keys, canvas halos, the `ASSISTANT_FEATURE_ENABLED` switch and the admin global pause — was removed in November 2026. Do not reintroduce an LLM feature without an explicit request and a PRD update.

Modelling feedback is deterministic. Diagnostics come from `src/lib/model-diagnostics.ts` (structured, with node/link IDs) and drive the Issues panel, which outlines the focused issue's elements on the canvas, plus the inline equation and unit messages in the inspector. Simulation problems come from the engine as `SimulationIssue`s. Diagnostics are available to everyone.

The live InsForge project still holds the `studio_assistance_settings` / `studio_assistance_audit` tables and historical `guide_request` research events; keep them readable for export compatibility. `migrations/20261113123818_retire-ai-assistance.sql` (applied 2026-11-13) made the `studio_assistance_status` / `studio_set_assistance` RPCs uncallable by signed-in users and disabled the `kelger:assistance` realtime channel; its undo SQL is in the file. Dropping the tables needs separate approval and a backup. Retain legacy condition values only for storage/export compatibility, never as current access groups. Do not collect or expose personal data beyond what the approved study workflow needs.

The study focuses on usability: can participants complete modelling workflows, where do they get stuck, and how do they describe the experience? No learning-gain tests or external-AI comparison. Project-level activity is not participant-level UX evidence. Record build/task versions and account for familiarity across repeated rounds.

The admin console lists all authorised projects, keeps task-version and consent information, and removes group selectors and assessed learning-score forms. Analytics pools operational counts into one view and explicitly marks UX ratings/feedback as not yet collected. Historical learning scores and old assignments remain untouched; do not relabel them as UX measures. See `docs/ux-study-transition.md` for compatibility and test boundaries.

## Frontend and motion

Use `design.md` as the visual source of truth. Prefer the `Sora` / `DM Sans` / `IBM Plex Mono` type roles and the monochrome Ink / Graphite / Canvas / Panel / Mist / Rule palette defined there rather than ad hoc colors. The landing site and Studio share this system but have different composition rules.

When a behavior matches transitions.dev, use its documented transition and hooks. In particular:

- panel reveal for opening the inspector or Issues panel;
- texts reveal for the landing-site hero, used once and kept subtle;
- learn-more hover for landing-site track links;
- tabs sliding for CLD/SFD or inspector mode switches;
- tooltip open/close for toolbar affordances;
- toast open/close for connection and save feedback;
- skeleton reveal for loading a project;
- success check for an accepted share/export/save action;
- accordion expand for diagnostics and review details.

Preserve timing tokens and the reduced-motion guard. Do not add decorative motion to the canvas or use `transition: all`.

## Review checklist

- Does the change preserve model identity, operation versioning, and reconnect behavior?
- Is the change clearly owned by `/` (UTC2704 narrative) or `/studio` (product workflow)?
- Does `/` route visitors into `/studio` without requiring authentication or making unsupported research claims?
- Are loading, empty, error, offline, and permission states understandable?
- Can the main flow be completed with keyboard navigation and visible focus?
- Is color supported by text, icon, shape, or position?
- If InsForge is involved, are RLS/access implications and environment variables documented?
- Are tests and build results reported accurately?
