# Kelger architecture

This document shows the intended product shape behind the current prototype. A newly created project starts with an empty graph and works offline: the browser keeps its snapshot in `localStorage` and same-origin tabs exchange operations with `BroadcastChannel`. The planned durable path uses normalized, project-scoped node and edge rows with idempotent operations; see [Scalable model persistence](./persistence.md). The InsForge boundary is deliberately kept small so realtime persistence, auth, and study instrumentation can be added without redesigning the canvas.

## Route map

```mermaid
flowchart LR
    Landing[Public study overview<br/>/] --> Research[Research question + conditions]
    Landing --> StudioEntry[Studio entry<br/>/studio]
    StudioEntry --> Session[Project editor<br/>/studio/:sessionId]
    Identity[Sign-in<br/>/sign-in] --> AccountAnalytics[Account analytics<br/>/account/analytics]
    Admin[Facilitator console<br/>/admin] --> Config[Project condition assignment]
    AdminAnalytics[Admin analytics<br/>/admin/analytics] --> Config
    Config --> Session
    Research --> Session
    Identity --> Admin
    Identity --> Session
    Identity --> Profile[Profile<br/>/profile]
    Identity --> AdminAnalytics
```

The landing page explains the single pilot study and routes people into the product. The Studio entry page is the transition into projects, while the project route owns the actual modelling experience.

All product routes are gated by the shared authentication provider. With InsForge configured, identities use InsForge Auth and SSR cookies. Without it, the prototype uses a local email identity so offline work remains testable. Presence data is read from that identity; name, avatar, and cursor color are editable only on `/profile`.

Study condition assignment and the research rationale are described in [Study conditions](./study-environments.md). The current `/admin` console provisions project conditions and treats No AI as the baseline for every user. It remains intentionally local-only until facilitator auth, externally managed project provisioning, and InsForge RLS are configured.

The analytics routes are read-only summaries over the same local project and study configuration. They do not create a second telemetry system: account analytics summarizes the signed-in user's available local project state, while admin analytics summarizes project routing and model readiness. Cross-device analytics and consented research traces require a separately approved InsForge-backed data model.

## Collaboration loop

```mermaid
sequenceDiagram
    participant A as Learner A
    participant UI as Studio canvas
    participant State as Client graph state
    participant Transport as Local or InsForge transport
    participant B as Learner B

    A->>UI: Select or edit a model element
    UI->>State: Create an optimistic operation
    State->>UI: Render the local revision immediately
    State->>Transport: Persist locally + broadcast revision
    Transport-->>B: Deliver operation to collaborators
    B->>State: Reconcile remote revision
    State-->>UI: Update graph, presence, and issue state
```

Operations are the collaboration primitive. A snapshot is useful for loading a project, but live edits should remain appendable and attributable so the study can reconstruct what changed and when. InsForge Realtime is optional; the local transport is the default path when no public InsForge credentials are present.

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

The administration path is a routing seam for the experiment, not an intervention itself. The facilitator assigns a project/team to one of `no_ai`, `external_ai`, or `integrated_ai`, and the Studio exposes the effective condition for verification. The evaluation boundary and measures are defined in [Study conditions](./study-environments.md).
