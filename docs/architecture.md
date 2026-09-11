# Nodal architecture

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

Study condition assignment and the research rationale are described in [Study conditions](./study-environments.md). The current `/admin` console lists users known to the current browser and supports project assignments plus optional user overrides for routing tests. It remains intentionally local-only until facilitator auth, a protected InsForge user directory, and InsForge RLS are configured.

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
    Formula[Flow equation<br/>10 or Population * 0.1] --> Rate[Flow connection / rate]
    Rate -->|inflow| Stock[Stock / level]
    Stock -->|current level at time t| Formula
    Stock -->|outflow connection| Rate
    Integrate[Euler integration<br/>level(t + Δt) = level(t) + (inflow − outflow) × Δt]
    Rate --> Integrate
    Integrate --> Stock
```

Stocks are state variables with an initial level. Flow equations are evaluated against the current stock and numeric variable values at every time step, then the connected rates are integrated into the next stock level. The Flow tool stores a rate connection directly on the stock/cloud edge, while legacy standalone flow nodes remain readable. Causal arrows that do not represent a flow connection remain available to formulas but do not change stock accounting. The local runner reports missing or invalid equations and incomplete stock-flow connections instead of fabricating a trend. Polarity is a displayed annotation for causal arrows; direct stock–flow and cloud–flow links use direction for physical accounting, matching Vensim’s distinction.

## Integrated AI support

```mermaid
flowchart TD
    Event[Explicit help request or simulation]
    Context[Structured project context<br/>graph + revision + task state]
    Policy[Frozen intervention policy]
    Ladder{Choose one rung}
    Prompt[Next step<br/>where to look]
    HintRung[Targeted hint<br/>repeat request only]
    Hint[Explanation<br/>concept questions]
    Phrase[Server-side phrasing<br/>OpenAI or Ollama]
    Focus[Validated node/link focus]
    Trace[Consented study trace]

    Event --> Context --> Policy --> Ladder
    Ladder --> Prompt
    Ladder --> HintRung
    Ladder --> Hint
    Policy --> Phrase
    Phrase --> UI[Guide surface]
    Policy --> Focus
    Policy --> Trace
```

The policy chooses the prompt type and grounding targets. The phrasing provider only phrases that approved action; it must not invent graph facts, silently alter the model, or produce a complete model. The trace stores the event, targets, learner question, delivered message, and outcome. Today it is a bounded local store per project (`src/lib/guidance-trace.ts`) with a manual JSON export; the consented InsForge path is described in `docs/persistence.md`.

Diagnostics are computed by `src/lib/model-diagnostics.ts` as structured, ID-bearing entries and shared by the Issues panel, the policy's target selection, and the prompt context. The server recomputes them on every guide request and adds task-key checks from the server-only `src/lib/task-keys/` registry, selected by the study assignment's `taskVersion`.

The current implementation keeps this boundary in `/api/intervention`: `local-rules-v2` selects a rung, then `src/lib/ai-provider.ts` sends a chat conversation (system rules, prior turns, current user message) server-side. Ollama is called through `/api/chat` and OpenAI through `/chat/completions`, both with the same message array and JSON-schema output. OpenAI (`gpt-4o-mini` by default) is used when `OPENAI_API_KEY` is configured; otherwise Ollama (`llama3.2:latest`) is the local fallback. The provider is asked for structured JSON (`message`, `highlightNodeIds`, `highlightLinkIds`) built by `src/lib/guidance-prompts.ts`; `src/lib/guidance-guard.ts` validates the message and the highlight IDs are clipped to the policy's allowed set. A rejected reply is retried once with the rule named. The response records which provider and model produced the text. Malformed or unavailable output returns a neutral error; there is no hidden rule-based learner message.

The administration path is a routing seam for the experiment, not an intervention itself. The facilitator assigns a project/team to one of `no_ai`, `external_ai`, or `integrated_ai`, and the Studio exposes the effective condition for verification. The evaluation boundary and measures are defined in [Study conditions](./study-environments.md).
