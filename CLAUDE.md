# Claude Code project guidance

Start with `AGENTS.md`, then read the relevant sections of `PRD.md` and `design.md`. These files describe the shared project contract for the collaborative Vensim and AI tutoring work.

## Mission

Build a clear UTC2704 experience: a public landing site at `/` that explains the pilot, a calm, dependable Studio at `/studio` where teams construct CLDs and SFDs, and a facilitator console at `/admin` for routing projects into explicit study conditions.

The landing site is narrative and public. The Studio is the learner product. Account analytics is a read-only learner summary, while the admin console and admin analytics are separate research-operations surfaces. Keep their layouts, loading behavior, and responsibilities distinct even though they share brand tokens and navigation. The signed-in avatar is the single global account menu; avoid duplicate top-level account links.

The attached research proposal is evidence for the product direction. Treat its research questions, intervention ladder, study conditions, and measures as deliberate constraints where the PRD adopts them. Treat its proposed methodology as study context, not as permission to add unreviewed data collection or claims.

## Claude task loop

1. Inspect the current tree and identify whether the task belongs to `/`, `/studio`, or the legacy Vite/Go reference.
2. Read the applicable PRD requirements and design tokens before choosing an implementation.
3. Preserve existing graph semantics and simulation behavior unless the task explicitly changes them.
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

The intervention policy (`local-rules-v2`) chooses exactly one rung of step-by-step guidance:

```text
next_step -> targeted_hint        (explanation for general concept questions; observe otherwise)
```

`next_step` names which part of the model to look at and what to check; `targeted_hint` is given only on a repeat request about the same target and says what is wrong there and the kind of fix, never the exact equation or link. Escalation is computed from the bounded `history` the client sends back, resets when the target changes, is blocked in simulation/sensitivity/delay stages until the learner writes a prediction, and never applies to direct answer requests. Each decision also carries `allowedNodeIds`/`allowedLinkIds` (targets plus one-hop neighbours), the only IDs a provider may highlight. The LLM only phrases the selected rung against structured context (`src/lib/guidance-prompts.ts`) and returns JSON `{ message, highlightNodeIds, highlightLinkIds }`; `src/lib/guidance-guard.ts` rejects leaks (exact edits, equations, task-key links, lists) with one stricter retry. It must not escalate the level, change target IDs, produce a complete model or list of steps, or mutate the graph silently. If the provider is unavailable, show a neutral error and provide no hidden substitute message.

The server-only `/api/intervention` route phrases through `src/lib/ai-provider.ts`: OpenAI when `OPENAI_API_KEY` is set (default `gpt-4o-mini`), otherwise Ollama (`llama3.2:latest`) as the local fallback; `AI_PROVIDER` can pin either. Keep the deterministic policy as the action selector, bound the graph context, keep provider keys out of client code, and return the neutral `AI_UNAVAILABLE` error when the provider is unreachable or its response fails validation.

Diagnostics come from `src/lib/model-diagnostics.ts` (structured, with node/link IDs) and are recomputed server-side; task-specific checks in `src/lib/task-keys/` are server-only. Keep `no_ai`, `external_ai`, and `integrated_ai` study conditions explicit and testable. Do not collect or expose personal data beyond what the approved study workflow needs.

The study question is whether model-aware AI integration adds value beyond no AI and separate-window ChatGPT during collaborative Systems Dynamics modelling. The primary unit is a team-created model; individual post-tests remain individual-level evidence.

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
