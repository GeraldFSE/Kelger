# Kelger architecture

This document shows the product shape behind the current build. Every project lives in InsForge: normalized, project-scoped node and edge rows saved through idempotent operations (see [Scalable model persistence](./persistence.md)). The browser keeps only a recovery draft and the time bounds in `localStorage`; there is no offline or local-only project mode, and the browser-local account was removed on 2026-10-12.

## Route map

```mermaid
flowchart LR
    Landing[Public pilot overview<br/>/] --> StudioEntry[Project list<br/>/studio]
    Identity[Sign-in<br/>/sign-in] --> StudioEntry
    StudioEntry --> Session[Project editor<br/>/studio/:sessionId]
    Identity --> Account[Account<br/>/account]
    Identity --> Admin[Admin console<br/>/admin]
    Admin -->|read-only inspection| Session
```

The landing page explains the single UX pilot and routes people into the Studio without requiring sign-in. The project list is the transition into projects, while the project route owns the modelling experience.

Product routes are gated by the shared authentication provider using InsForge Auth with SSR cookies. Without `NEXT_PUBLIC_INSFORGE_URL` / `NEXT_PUBLIC_INSFORGE_ANON_KEY` the sign-in page explains that no backend is configured. Presence reads display name, avatar and cursor colour from the profile, which is edited only on `/account` (`/profile` redirects there).

`/admin` is the single admin surface. `requireStudioAdmin()` (`src/lib/admin-server.ts`) calls the `studio_identity` RPC server-side and redirects anyone who is not an allowlisted admin to `/studio` (or `/sign-in` when signed out). The console reads the admin-only `studio_admin_overview` RPC: paginated account and project rows, creator and latest editor, and pooled operational counts. UX ratings and feedback are shown as not yet collected. Admins open other users' projects read-only. `/admin/analytics` and `/account/analytics` are kept only as redirects to `/admin` for admins; there is no learner-facing analytics page. There are no study-group selectors or assessed-score forms; see [UX study transition](./ux-study-transition.md).

## Collaboration loop

```mermaid
sequenceDiagram
    participant A as Learner A
    participant UI as Studio canvas
    participant State as Client graph state
    participant DB as InsForge database
    participant RT as InsForge realtime
    participant B as Learner B

    A->>UI: Select or edit a model element
    UI->>State: Create an optimistic operation
    State->>UI: Render the local revision immediately
    State->>DB: Persist operation (idempotent ID, revision check)
    DB-->>RT: project_changed notification
    RT-->>B: Invalidate
    B->>DB: Reload authoritative model
    B->>UI: Update graph, presence, and issue state
```

Operations are the collaboration primitive. A snapshot is used for loading and recovery, but live edits remain appendable and attributable. Graph changes always go through the database; realtime carries invalidation, presence and cursors, never a peer's model as truth. Same-origin tabs also exchange presence over `BroadcastChannel`. If realtime is unavailable the Studio shows the offline state and catches up on reconnect. See [Collaboration](./collaboration.md) and [Multi-device sync](./multi-device-sync.md).

## Stock-and-flow simulation

```mermaid
flowchart LR
    Formula[Flow equation<br/>10 or Population * 0.1] --> Rate[Flow connection / rate]
    Rate -->|inflow| Stock[Stock / level]
    Stock -->|current level at time t| Formula
    Stock -->|outflow connection| Rate
    Integrate[Euler integration<br/>level(t + Δt) = level(t) + (inflow − outflow) × Δt]
    Rate --> Integrate
    Integrate --> Stock
```

Stocks are state variables with an initial level. The canvas graph is compiled into a UI-independent `SimulationModel` (`src/lib/sim-model.ts`: stocks, ordered equations, parameters, delays, dependency graph, structured issues) and run by `src/lib/sim-engine.ts` with Vensim time semantics (`INITIAL TIME`, `FINAL TIME`, `TIME STEP`, `SAVEPER`). Flow equations are evaluated against the current stock and variable values at every time step, then the connected rates are integrated into the next stock level. Level-based functions (`DELAY1`, `DELAY3`, `DELAY FIXED`, `SMOOTH`) keep per-call-site state advanced with the same Euler step; see `docs/sfd-functions.md` for the exact semantics. The Flow tool stores a rate connection directly on the stock/cloud edge, while legacy standalone flow nodes remain readable. Causal arrows that do not represent a flow connection remain available to formulas but do not change stock accounting. The local runner reports missing or invalid equations, circular dependencies, invalid time settings, non-finite results and undefined division as `SimulationIssue`s tied to element IDs instead of fabricating a trend. `src/lib/simulation-runs.ts` labels each run (base, parameter, delay), records revision and timestamp, and computes the summary metrics (final, min, max, peak time, overshoot, oscillation) that the overlay chart and the guide read. The frozen `inventory-v1` task lives in `src/lib/inventory-task-model.ts`. Polarity is a displayed annotation for causal arrows; direct stock–flow and cloud–flow links use direction for physical accounting, matching Vensim’s distinction.

## Integrated AI support

The assistant is built but hidden: `ASSISTANT_FEATURE_ENABLED` in `src/lib/product-features.ts` is `false`, which hides the panel and disables `/api/intervention`. All authorised users become eligible when it is released; the admin global pause and project permissions still apply.

```mermaid
flowchart TD
    Event[Explicit help request or simulation]
    Context[Structured project context<br/>graph + revision + task state]
    History[Chat history<br/>newest 6 turns]
    Prompt[One system prompt<br/>+ model JSON]
    Phrase[Server-side chat<br/>OpenAI, Gemini or Ollama]
    Leak[Thin leak check]
    Focus[Validated node/link highlights]
    Trace[Local guide trace]

    Event --> Context --> Prompt
    History --> Prompt
    Prompt --> Phrase --> Leak
    Leak --> UI[Guide thread]
    Leak --> Focus
    Leak --> Trace
```

The MVP guide has no policy layer. `src/lib/guide-prompt.ts` builds `[system, ...history, user]`: one fixed system prompt (one useful step per reply, never the complete model or exact equation, JSON reply with highlight IDs) followed by the newest six chat turns and a user message carrying the question plus the model as JSON. The JSON omits absent fields and empty lists and carries at most the top three diagnostics, because prompt-reading time dominates a local model's latency; Ollama requests use `keep_alive: "30m"` so the weights stay loaded between turns. Diagnostics are computed by `src/lib/model-diagnostics.ts` as structured, ID-bearing entries, recomputed on every request with the server-only task-key checks from `src/lib/task-keys/`, and included in that JSON so the model reads facts rather than inferring them.

`/api/intervention` validates and bounds the request (`src/lib/guide.ts`), calls the provider through `src/lib/ai-provider.ts` (Ollama `/api/chat`, OpenAI `/chat/completions`, or Gemini `models/{model}:generateContent` — the same message array and JSON-schema output; for Gemini the system prompt becomes `systemInstruction`, assistant turns become the `model` role, `additionalProperties` is stripped from the schema, and `thinkingConfig.thinkingLevel` defaults to `minimal` so replies take seconds rather than a minute), parses the reply, runs `src/lib/guide-leak.ts` (written-out equation, step list, task-key link or equation shape), and filters highlight IDs against the submitted model. A leak or a provider failure returns the neutral `AI_UNAVAILABLE` error with a failure stage for the trace; there is no retry and no hidden rule-based learner message. The response records which provider and model produced the text.

Providers with function calling (Gemini) receive a `highlight_elements` tool and return the message, highlight IDs and a short reason through one tool call (`src/lib/guide-tools.ts`, `src/lib/guide-phrase.ts`); OpenAI and Ollama return the same fields as JSON. The fixed prompt is versioned by `GUIDE_PROMPT_VERSION` in `src/lib/guidance-trace.ts`.

Legacy condition values (`no_ai`, `external_ai`, `integrated_ai`) are retained only for storage and export compatibility; they no longer route access or define study groups.
