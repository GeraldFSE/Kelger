# Nodal architecture

This document shows the intended product shape behind the current prototype. A newly created project starts with an empty graph and works offline: the browser keeps its snapshot in `localStorage` and same-origin tabs exchange operations with `BroadcastChannel`. The planned durable path uses normalized, project-scoped node and edge rows with idempotent operations; see [Scalable model persistence](./persistence.md). The InsForge boundary is deliberately kept small so realtime persistence, auth, and study instrumentation can be added without redesigning the canvas.

## Route map

```mermaid
flowchart LR
    Landing[UTC2704 landing<br/>/] --> Research[Research + two tracks]
    Landing --> StudioEntry[Studio entry<br/>/studio]
    StudioEntry --> Session[Project editor<br/>/studio/:sessionId]
    Identity[Sign-in<br/>/sign-in] --> AccountAnalytics[Account analytics<br/>/account/analytics]
    Admin[Study admin console<br/>/admin] --> Config[Study condition assignment]
    AdminAnalytics[Admin analytics<br/>/admin/analytics] --> Config
    Config --> Session
    Research --> Session
    Identity --> Admin
    Identity --> Session
    Identity --> Profile[Profile<br/>/profile]
    Identity --> AdminAnalytics
```

The landing page explains the programme and routes people into the product. The Studio entry page is the transition into work, while the project route owns the actual modelling experience.

All product routes are gated by the shared authentication provider. With InsForge configured, identities use InsForge Auth and SSR cookies. Without it, the prototype uses a local email identity so offline work remains testable. Presence data is read from that identity; name, avatar, and cursor color are editable only on `/profile`.

Study condition assignment and the research rationale are described in [Study environments](./study-environments.md). The current `/admin` console lists users known to the current browser and supports user-level overrides plus project fallbacks. It remains intentionally local-only until facilitator auth, a protected InsForge user directory, and InsForge RLS are configured.

The analytics routes are read-only summaries over the same local project and study configuration. They do not create a second telemetry system: account analytics summarizes the signed-in user's available local project state, while admin analytics summarizes known users, routing, and model readiness. Cross-device analytics and consented research traces require a separately approved InsForge-backed data model.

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
    Formula[Flow equation<br/>10 or Population * 0.1] --> Rate[Flow / rate]
    Rate -->|inflow| Stock[Stock / level]
    Stock -->|current level at time t| Formula
    Stock -->|outflow connection| Rate
    Integrate[Euler integration<br/>level(t + Δt) = level(t) + (inflow − outflow) × Δt]
    Rate --> Integrate
    Integrate --> Stock
```

Stocks are state variables with an initial level. Flow equations are evaluated against the current stock and numeric variable values at every time step, then the connected rates are integrated into the next stock level. Causal arrows that do not connect a flow and a stock remain available to formulas but do not change stock accounting. The local runner reports missing or invalid equations and incomplete stock-flow connections instead of fabricating a trend.

## Context-aware intervention

```mermaid
flowchart TD
    Event[Model edit, pause, issue, or simulation result]
    Context[Project context<br/>recent actions + model structure]
    Policy[Frozen intervention policy]
    Ladder{Choose one level}
    Observe[Observe]
    Prompt[Metacognitive prompt]
    Socratic[Socratic question]
    Hint[Targeted hint]
    Explain[Explanation]
    Correct[Direct correction]
    Phrase[Optional server-side phrasing]
    Trace[Consented study trace]

    Event --> Context --> Policy --> Ladder
    Ladder --> Observe
    Ladder --> Prompt
    Ladder --> Socratic
    Ladder --> Hint
    Ladder --> Explain
    Ladder --> Correct
    Policy --> Phrase
    Phrase --> UI[Guide surface]
    Policy --> Trace
```

The policy chooses the support level and grounding targets. Any language model should phrase only that approved action; it must not invent graph facts, silently alter the model, or decide to skip the ladder. The trace stores the event, selected level, target node or edge, learner response, and outcome only after the appropriate consent flow.

The current local implementation keeps this boundary in `/api/intervention`: `local-rules-v1` selects the action, then a server-only Ollama call phrases it using the bounded graph context. The installed low-resource default is `llama3.2:latest`; malformed or unavailable model output receives an explicit safe fallback message. Reactive requests and autonomous event checks are functional, but this is not yet the offline-trained classifier proposed for the final autonomous evaluation.

The administration path is a routing seam for the experiment, not an intervention itself. The facilitator assigns a pseudonymous user or project to one condition, and the Studio exposes the effective condition for verification. User assignments override project assignments, which override the default. The evaluation boundary and measures are defined in [Study environments](./study-environments.md).
