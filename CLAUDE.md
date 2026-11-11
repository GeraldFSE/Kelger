# Claude Code project guidance

Start with `AGENTS.md`, then read the relevant sections of `PRD.md` and `design.md`. These files describe the shared project contract for the collaborative Vensim and AI tutoring work.

## Mission

The app is named **Kelger**. Use that name in UI, metadata and exports. Retain legacy storage keys, realtime channels and backend identifiers so saved projects and chats remain compatible.

Build a clear UTC2704 experience: a public landing site at `/` that explains the UX pilot, a calm, dependable Studio at `/studio` for constructing CLDs and SFDs, and an admin console at `/admin` for reviewing projects and UX study operations. There are no AI-access groups or learning-outcome comparisons.

The landing site is narrative and public. The Studio is the learner product. `/account` holds learner identity and presence settings; there is no learner analytics page. The admin console at `/admin` is the separate research-operations surface and absorbs the old analytics routes, which now redirect there. Keep their layouts, loading behavior, and responsibilities distinct even though they share brand tokens and navigation. The signed-in avatar is the single global account menu; avoid duplicate top-level account links.

The revised PRD supersedes the old three-condition proposal. Elkan drafts the UX research question, motivation, methodology and budget; the team reviews it for Prof Nav's approval before continuing the interim report. Proposed surveys, task timing, participants and two rounds are not permission to add unreviewed collection or claims.

## Claude task loop

1. Inspect the current tree and identify whether the task belongs to `/`, `/studio`, or the legacy Vite/Go reference.
2. Read the applicable PRD requirements and design tokens before choosing an implementation.
3. Preserve existing graph semantics and simulation behavior unless the task explicitly changes them. Simulation semantics (time controls, INTEG, functions, delays, issue codes, run metrics) are specified in `docs/sfd-functions.md`; extend that page with any engine change and keep `src/lib/inventory-task-model.ts` frozen unless a new task version is requested.
4. Keep UI, domain logic, persistence, and AI policy boundaries separate.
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

Use the SDK's SSR helpers for auth flows, and keep privileged clients and provider keys server-only. Realtime should carry accepted operations and ephemeral presence; the database should carry normalized project/node/edge rows, versioned checkpoints, and append-only operations or research events. Follow `docs/persistence.md` for idempotent node/arrow CRUD, indexes, batch deletes, and the offline migration boundary.

## AI boundaries

The integrated guide is an MVP chat flow (`src/lib/guide.ts`, `src/lib/guide-prompt.ts`, `src/lib/guide-leak.ts`): the browser sends the learner's question (or none for `Next step`), the newest six chat turns, and the live model; the server recomputes structured diagnostics, builds `[system, ...history, user]` with the model as JSON, and asks the provider for a message plus highlight ids — via the `highlight_elements` tool on providers with function calling (Gemini; `src/lib/guide-tools.ts`, `src/lib/guide-phrase.ts`), or as JSON fields elsewhere. Highlighted elements get a monochrome halo on the canvas. One fixed system prompt (`GUIDE_PROMPT_VERSION` in `src/lib/guidance-trace.ts`, bump it when the wording changes) answers concept questions first, then asks for one useful step at a time naming elements by label; the user message carries the two top findings (task-key first, see `sortDiagnostics`), an instruction to paraphrase them, the guide's previous reply, and the model JSON with learner notes and a shape summary. It forbids the complete model or exact equation; there is no policy ladder, no rung, and no retry. `checkLeak` rejects a written-out equation, a numbered step list, or the task key's required links/equation shapes and returns the neutral `AI_UNAVAILABLE` error instead. Highlight IDs are filtered against the submitted model on the server and against the live model in the browser. The LLM must not mutate the graph; it can only phrase and point.

The server-only `/api/intervention` route phrases through `src/lib/ai-provider.ts`: OpenAI when `OPENAI_API_KEY` is set (default `gpt-4o-mini`), else Gemini when `GEMINI_API_KEY` is set (default `gemini-3.6-flash`, minimal thinking), otherwise Ollama (`llama3.2:latest`) as the local fallback; `AI_PROVIDER` can pin any of the three. Keep the diagnostics ranking as the only "policy" (it decides which finding the guide is told to focus on), bound the graph context, keep provider keys out of client code, and return the neutral `AI_UNAVAILABLE` error when the provider is unreachable or its response fails validation.

Diagnostics come from `src/lib/model-diagnostics.ts` (structured, with node/link IDs) and are recomputed server-side and included in the prompt JSON; task-specific checks and leak patterns in `src/lib/task-keys/` are server-only. Diagnostics are available to everyone. Retain legacy condition values only for storage/export compatibility, never as current access groups. Do not collect or expose personal data beyond what the approved study workflow needs.

The study focuses on usability: can participants complete modelling workflows, where do they get stuck, and how do they describe the experience? No learning-gain tests or external-AI comparison. Project-level activity is not participant-level UX evidence. Record build/task versions and account for familiarity across repeated rounds.

All authorised users get assistant eligibility by default, but `ASSISTANT_FEATURE_ENABLED` remains false until an explicit release request. Keep the code and saved chats. When enabled, the admin global pause and project permissions still apply. Do not silently release the assistant while removing group segregation.

The admin console lists all authorised projects, keeps task-version and consent information, and removes group selectors and assessed learning-score forms. Analytics pools operational counts into one view and explicitly marks UX ratings/feedback as not yet collected. Historical learning scores and old assignments remain untouched; do not relabel them as UX measures. See `docs/ux-study-transition.md` for compatibility and test boundaries.

## Frontend and motion

Use `design.md` as the visual source of truth. Prefer the `Sora` / `DM Sans` / `IBM Plex Mono` type roles and the monochrome Ink / Graphite / Canvas / Panel / Mist / Rule palette defined there rather than ad hoc colors. The landing site and Studio share this system but have different composition rules.

When a behavior matches transitions.dev, use its documented transition and hooks. In particular:

- panel reveal for opening the contextual tutor/inspector;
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
- If AI is involved, are policy selection, target scope, user acceptance, and trace fields explicit?
- If InsForge is involved, are RLS/access implications and environment variables documented?
- Are tests and build results reported accurately?
