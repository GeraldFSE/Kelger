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

Stocks are state variables with an initial level. The canvas graph is compiled into a UI-independent `SimulationModel` (`src/lib/sim-model.ts`: stocks, ordered equations, parameters, delays, dependency graph, structured issues) and run by `src/lib/sim-engine.ts` with Vensim time semantics (`INITIAL TIME`, `FINAL TIME`, `TIME STEP`, `SAVEPER`). Flow equations are evaluated against the current stock and variable values at every time step, then the connected rates are integrated into the next stock level. Level-based functions (`DELAY1`, `DELAY3`, `DELAY FIXED`, `SMOOTH`) keep per-call-site state advanced with the same Euler step; see `docs/sfd-functions.md` for the exact semantics. The Flow tool stores a rate connection directly on the stock/cloud edge, while legacy standalone flow nodes remain readable. Causal arrows that do not represent a flow connection remain available to formulas but do not change stock accounting. The local runner reports missing or invalid equations, circular dependencies, invalid time settings, non-finite results and undefined division as `SimulationIssue`s tied to element IDs instead of fabricating a trend. `src/lib/simulation-runs.ts` labels each run (base, parameter, delay), records revision and timestamp, and computes the summary metrics (final, min, max, peak time, overshoot, oscillation) that the overlay chart and the run export read. The frozen `inventory-v1` task lives in `src/lib/inventory-task-model.ts`. Polarity is a displayed annotation for causal arrows; direct stock–flow and cloud–flow links use direction for physical accounting, matching Vensim’s distinction.

## Model feedback

```mermaid
flowchart LR
    Model[Live nodes and edges] --> Diagnose[diagnoseModel<br/>src/lib/model-diagnostics.ts]
    Diagnose --> Issues[Issues panel<br/>click to select and outline]
    Diagnose --> Inline[Inspector equation and unit messages]
    Run[Simulation run] --> SimIssues[SimulationIssue list<br/>tied to element IDs]
    SimIssues --> Results[Results dialog errors and notes]
```

Kelger gives modelling feedback without an AI layer. `src/lib/model-diagnostics.ts` returns structured, ID-bearing diagnostics (missing initial values, invalid or missing equations, unknown references, unsigned causal links, disconnected elements, algebraic cycles, unit mismatches, shadow-variable problems). The Issues panel lists them and outlines the affected elements on the canvas; equation and unit problems also show under the matching inspector fields. Simulation problems come from the engine as `SimulationIssue`s and appear in the results dialog.

The integrated AI guide (chat panel, `/api/intervention`, OpenAI/Gemini/Ollama providers, leak check, canvas halos and the admin global pause) was removed in November 2026. The `studio_assistance_*` tables and historical `guide_request` research events remain in the database for compatibility. [`migrations/20261113123818_retire-ai-assistance.sql`](../migrations/20261113123818_retire-ai-assistance.sql) (applied 2026-11-13) revoked the assistance RPCs from signed-in users and disabled the `kelger:assistance` realtime channel; no rows were deleted.

Legacy condition values (`no_ai`, `external_ai`, `integrated_ai`) are retained only for storage and export compatibility; they no longer route access or define study groups.
