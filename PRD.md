# UTC2704 + Simfella Learning Studio - Product Requirements

Status: Draft for Team 2 and the combined team

Working title: UTC2704 / Simfella Learning Studio

Primary audience: RC4 students learning and practising Systems Thinking (ST) and Systems Dynamics (SD)

Product owner for this slice: Team 2, collaborative Vensim / Simfella

## 1. Document boundary

The attached `UTC2704 Research Proposal.pdf` is a research proposal, not an implementation contract. It contains research aims, a proposed study design, candidate measures, and expected contributions. This PRD translates the parts relevant to the shared product into buildable requirements and keeps research-only decisions visible as feature flags or study tooling.

| Source | Binding interpretation | Not automatically binding |
| --- | --- | --- |
| User request | Combine both teams' work; start from the existing collaborative Vensim repo; simplify the runtime around Next.js; consider InsForge for backend and hosting; use shadcn/ui, frontend-design, and transitions.dev | A specific product name, final hosting vendor, or exact migration sequence |
| Research proposal, Project 2 | Build a graph-aware intervention agent that observes model state and project context, chooses an assistance level, and preserves student reasoning | The proposal's participant protocol, sample, annotation process, or study claims as product UX requirements |
| Research proposal, combined vision | Work toward an AI-augmented Systems Thinking learning environment that understands both the learner and the model | A requirement to ship every portal or tutoring capability in the first milestone |
| Existing `leslieyip02/vensim` repo | Reuse the graph model, editing behavior, simulation concepts, tests, and shadcn component setup where practical | Retaining Docker, Go, in-memory rooms, or the exact Vite structure in the new runtime |

The product must never claim that a learner improved, that an intervention was necessary, or that the research hypothesis was supported unless those claims come from an approved study analysis.

## 2. Product summary

UTC2704 / Simfella Learning Studio has two connected surfaces:

- A public UTC2704 landing site at `/` that explains the research programme, the two complementary project tracks, and the combined vision.
- The actual product at `/studio`: a collaborative, browser-based project where students build Causal Loop Diagrams (CLDs) and Stock-and-Flow Diagrams (SFDs), simulate model behaviour, and receive help grounded in the model they are constructing.

The core product promise is:

> Make systems reasoning visible, editable, shareable, and teachable - without taking the reasoning away from the learner.

The Team 2 research focus is narrower than the full product vision. The editor, collaboration, validation, and SFD simulation are the instrument. The research test is whether an intervention policy can use the evolving model and task history history to decide when to remain silent and when to provide an appropriate level of support.

The studio has two connected product capabilities:

1. A model project for creating, editing, validating, simulating, and collaboratively reviewing CLDs and SFDs.
2. A learning support layer that can answer questions, provide Socratic guidance, and, when the research mode enables it, decide whether and how strongly to intervene.

### 2.1 Information architecture

| Route | Surface | Purpose | Access |
| --- | --- | --- | --- |
| `/` | UTC2704 landing site | Explain the programme, show how the adaptive tutor and context-aware modelling work complement one another, and invite visitors into the studio | Public; no sign-in required |
| `/studio` | Studio entry | Create a project or continue to a recent project | Public entry; project permissions apply after entry |
| `/studio/[sessionId]` | Studio project | Build, collaborate, validate, simulate, and receive grounded support | Project member or permitted participant |
| `/account/analytics` | Account analytics | Review a read-only local summary of the user's available project activity | Signed-in user |
| `/admin` | Study administration | Set a default condition and assign a pseudonymous participant code plus condition to an individual project | Facilitator/researcher prototype; local-only until authenticated backend access exists |
| `/admin/analytics` | Study analytics | Review read-only local summaries of users, routing, project activity, and model readiness | Facilitator/researcher prototype; local-only until authenticated backend access exists |

The landing site is a programme-level narrative surface, not a second dashboard. It should contain no live editing canvas and should not require a database read for its first meaningful paint. The studio is the product surface and should open directly into an actionable project flow.

The shared navigation should make the relationship obvious:

- Landing site primary CTA: `Open Studio` -> `/studio`.
- Studio utility link: `About UTC2704` -> `/`.
- The studio header should not be confused with the landing site's research navigation.

Landing-site content must describe research as a project or prototype, use approved wording for hypotheses and expected contributions, and never present unverified study outcomes as facts.

### 2.2 Research question and experimental boundary

The primary Team 2 question is:

> How should an AI use model-state, temporal, and task history learner-history information to determine when and how to intervene during Systems Dynamics modelling?

The three-condition evaluation compares:

| Condition | Support exposed to the learner | Research contrast |
| --- | --- | --- |
| `conventional` | Editor, validation, and simulation; no graph-aware AI guidance | Baseline modelling performance and natural recovery |
| `reactive` | Graph-aware help only after an explicit learner request | Learner-controlled timing of grounded support |
| `autonomous` | Policy evaluation after relevant modelling events and possible impasse; `observe` is allowed | Context-aware timing and intervention strength |

All conditions should use the same editor, task, diagnostics, instructions, and time allowance unless a versioned study configuration explicitly changes them. The proposal describes the main evaluation as individual-use. Collaboration is a product capability, but it must be held constant or treated as a separate experimental factor; it must not be allowed to confound the first three-condition comparison.

Primary outcomes are model quality and Systems Thinking reasoning, including feedback structures, polarity, stock-and-flow correctness, equation validity, behaviour-over-time explanations, leverage-point reasoning, and transfer to an unseen problem. Process outcomes include independent recovery, time to recovery, help requests, intervention count and level, escalation sequences, revisions following help, self-reported reliance, and expert judgements of whether sampled autonomous interventions were necessary. These are measurement capabilities and hypotheses, not expected results.

## 3. Goals

- Give two or more students a reliable shared model canvas with visible presence and low-friction collaboration.
- Preserve the useful graph and simulation behavior already present in Simfella while reducing local setup and deployment complexity.
- Connect AI support to the current graph, diagnostics, task rubric, and interaction history rather than presenting an ungrounded chatbot.
- Support three research conditions with the same editor and task flow: conventional support, reactive graph-aware help, and autonomous context-aware intervention.
- Produce consented, timestamped, privacy-conscious traces that allow model quality, reasoning, recovery, intervention, and reliance to be studied.
- Make the interface calm enough for novices to learn and precise enough for facilitators and researchers to inspect.

## 4. Non-goals for the first release

- Rebuilding every feature of commercial Vensim.
- Full import compatibility with arbitrary Vensim files.
- Automatically generating a complete model for a student.
- A general-purpose chat product disconnected from the active model.
- Production-scale multi-region collaboration before the study workflow is reliable.
- Treating an LLM as the intervention policy or allowing it to silently modify a model.
- Requiring Docker or a custom Go runtime for local development.

## 5. Users and jobs to be done

### Learner

When working on an unfamiliar system, I want to externalise variables, relationships, feedback loops, stocks, flows, and equations with a peer, so that I can reason about the system instead of fighting the tool.

When I am stuck, I want help that is specific to the issue in front of me and scaled to my understanding, so that I can recover independently where possible.

### Facilitator or researcher

When running a learning task, I want to configure a study condition, give participants a controlled task, inspect the final model and interaction trace, and export study-ready data without exposing unnecessary personal information.

### Systems Dynamics reviewer

When reviewing an intervention or model revision, I want to see the local graph state, detected issue, recent edits, inactivity, prior assistance, and resulting revision in one place, so that my judgement is grounded in context.

## 6. Product principles

- Learner agency over completion: the product should help a learner think, not merely finish a diagram.
- Model before message: every AI message should be anchored to a model element, diagnostic, task, or explicit learner question.
- Quiet by default: observe silently when intervention evidence is weak; do not interrupt productive struggle.
- Reversible actions: any AI-suggested model change is previewed and explicitly accepted before it changes the graph.
- One source of truth: the server-backed model revision is authoritative; clients may optimistically render but must reconcile safely.
- Research transparency: study modes, logging, model versions, and intervention decisions are inspectable and versioned.

## 7. MVP scope and requirements

Priority uses P0 = required for a usable study prototype, P1 = required for the combined research workflow, P2 = useful follow-up.

### Project and access

Projects belong to individual accounts or local individual identities. There is no organization or team layer in the product. Collaboration happens through a shared project link.

- P0 `LAND-01`: The public `/` route explains UTC2704 and loads without authentication.
- P0 `LAND-02`: The landing site introduces the two complementary tracks: adaptive Socratic tutoring and context-aware collaborative modelling.
- P0 `LAND-03`: The landing site has a clear `Open Studio` action that routes to `/studio` and a secondary path to learn about the combined vision.
- P0 `LAND-04`: The landing site is responsive, keyboard navigable, performant, and usable without motion.
- P0 `STUDIO-01`: `/studio` is the product entry point for creating or continuing a project; the editor is not mounted on `/`.
- P0 `PROJECT-01`: A user can create a uniquely identified project with an empty model; starter tasks are optional follow-on content, never an implicit demo state.
- P0 `PROJECT-02`: A collaborator can open a project by following a shared project link.
- P0 `PROJECT-03`: The project shows connection state, active collaborators, and the last server-confirmed revision.
- P0 `PROJECT-04`: A user can close and reopen a project without losing the persisted model.
- P1 `PROJECT-05`: Facilitators can create a task with instructions, a reference model or rubric, time allowance, and enabled research condition.
- P1 `PROJECT-06`: Study participants can use a pseudonymous participant code; personal identifiers are not required in model traces.

### Study administration

- P1 `STUDY-ADMIN-01`: A facilitator can choose the default study condition for new local projects.
- P1 `STUDY-ADMIN-02`: A facilitator can assign `conventional`, `reactive`, or `autonomous` plus a pseudonymous participant code to an individual project.
- P1 `STUDY-ADMIN-03`: The active condition is visible in the Studio project so routing can be verified without relying on colour alone.
- P1 `STUDY-ADMIN-04`: The local prototype must clearly identify that browser storage is not an authentication boundary; production administration requires facilitator auth, RLS, revisioned configuration, and an audit trail.

### Analytics

- P1 `ANALYTICS-01`: A signed-in user can open `/account/analytics` and see a read-only local summary of available projects, nodes, arrows, saved revisions, sharing state, and model element mix.
- P1 `ANALYTICS-02`: A facilitator can open `/admin/analytics` and see known users, explicit user/project condition assignments, fallback usage, project privacy, saved revisions, and basic stock-and-flow readiness.
- P1 `ANALYTICS-03`: Local analytics must be derived from existing browser state, avoid invented event data, and identify that it is not cross-device or research-grade telemetry.
- P2 `ANALYTICS-04`: With approved consent and InsForge schema, add versioned research traces and facilitator-only analytics without exposing personal data to ordinary project members.

### CLD and SFD modelling

- P0 `MOD-01`: Users can add, select, move, edit, and delete CLD variables/nodes and causal links.
- P0 `MOD-02`: Causal links support polarity (`+`, `-`, or unset), labels, descriptions, and loop detection/labels.
- P0 `MOD-03`: Users can add and edit SFD stocks, flows, clouds, equations, parameters, and initial values.
- P0 `MOD-04`: The editor supports the existing Simfella interaction vocabulary: select, add node, add edge, add stock, add cloud, add flow, and add loop.
- P0 `MOD-05`: The editor supports pan, zoom, grid snapping, multi-select, keyboard shortcuts, and an inspector for the selected entity.
- P0 `MOD-06`: A model can be exported as a versioned JSON document and imported into a project.
- P1 `MOD-07`: The UI can switch between CLD and SFD-oriented views without duplicating the underlying model identity.
- P1 `MOD-08`: The task layer can mark elements or relationships as relevant to a rubric without changing the learner's visible model.

### Collaboration

- P0 `COL-01`: A graph edit made by one collaborator appears for other connected collaborators within an agreed target of 500 ms under normal network conditions.
- P0 `COL-02`: Collaborators have distinct cursors or presence indicators and selected entities show who is editing them.
- P0 `COL-03`: A reconnecting client receives a server snapshot and safely reapplies only valid local edits that occurred after the snapshot.
- P0 `COL-04`: Operations have a unique idempotency key, actor, project, base revision, server revision, timestamp, and schema version.
- P0 `COL-05`: Stale or conflicting operations do not silently overwrite newer data. The client is reconciled to the server revision and the user receives a clear status message when needed.
- P1 `COL-06`: A facilitator can pause editing for a study task or switch the project to view-only review mode.

### Validation and simulation

- P0 `SIM-01`: The project validates missing labels, duplicate labels, missing equations, missing stock initial values, invalid links, and incomplete stock-flow structure.
- P0 `SIM-02`: A user can set start time, end time, and delta, run a simulation, and view time-series output for selected variables and stocks.
- P0 `SIM-03`: Simulation errors identify the relevant entity and actionable cause in plain language.
- P1 `SIM-04`: Simulation results and validation snapshots can be attached to the interaction trace without storing unnecessary duplicate graph payloads.
- P1 `SIM-05`: The simulator has deterministic tests for equation evaluation, dependency ordering, circular dependencies, and non-negative stock behavior.

### AI tutoring and intervention

- P0 `AI-01`: A learner can ask a model-grounded question and receive a Socratic response that references the relevant entity or diagnostic when one exists.
- P0 `AI-02`: The tutor can explain core concepts: causal relationships and polarity, feedback loops, stocks and flows, behaviour over time, and model interpretation.
- P1 `AI-03`: The intervention service receives a structured context containing current graph summary, diagnosed issue, issue age, inactivity, recent progress, prior similar events, prior AI assistance, task instructions, and rubric context.
- P1 `AI-04`: The intervention policy chooses exactly one action from this ordered ladder: `observe`, `metacognitive_prompt`, `socratic_question`, `targeted_hint`, `explanation`, `direct_correction`.
- P1 `AI-05`: `observe` is a real, logged decision that does not interrupt the learner.
- P1 `AI-06`: The LLM phrases the action selected by the policy. It does not choose a stronger level, invent a different target, generate a complete model, or silently edit the graph.
- P1 `AI-07`: Any direct correction is limited to the diagnosed issue, rendered as a specific suggested patch, and requires explicit learner acceptance.
- P1 `AI-08`: The UI shows why an intervention appeared in plain language: target, detected issue, current support level, and an option to dismiss or request more help.
- P2 `AI-09`: Reviewers can annotate sampled episodes with warranted/not warranted and appropriate support level.
- P2 `AI-10`: A frozen classifier version and feature set can be selected for the autonomous research condition.

### Study support and traceability

- P1 `STUDY-01`: The project supports feature-flagged conditions:
  - `conventional`: editor, validation, and simulation; no graph-aware AI guidance.
  - `reactive`: graph-aware assistance only after an explicit help request.
  - `autonomous`: policy evaluation after relevant modelling events and during possible impasse; the policy may choose `observe`.
- P1 `STUDY-02`: All conditions use the same editor, task, time allowance, diagnostics, and instructions unless the study configuration explicitly says otherwise.
- P1 `TRACE-01`: With consent, record timestamped model operations, validation results, simulation runs, help requests, intervention decisions, displayed messages, accepted/rejected patches, inactivity windows, reconnection events, and client/server revisions.
- P1 `TRACE-02`: Trace records include schema version, task version, study condition, policy version, and model version.
- P1 `TRACE-03`: A participant or facilitator can export the final model and a de-identified trace for approved analysis.
- P2 `TRACE-04`: Researchers can replay a local interaction episode with the model state and event timeline visible side by side.

## 8. Core user flows

### Flow 0: discover UTC2704 and open Studio

1. A visitor lands on `/` and immediately understands that UTC2704 is exploring AI-augmented Systems Thinking education.
2. The visitor sees the relationship between the adaptive tutor track and the context-aware modelling track.
3. The visitor selects `Open Studio` and arrives at `/studio`.
4. The visitor creates or opens a project without having to understand the research architecture first.

### Flow A: create or open a project

1. The user lands on a quiet start screen with one clear `Create project` action and a list of recent projects.
2. Creating a project opens a named model and assigns the creator an ephemeral or authenticated identity.
3. A collaborator opens a shared project link directly; the latest snapshot and connection state load in the editor.
4. The user sees the canvas before optional setup panels; the first action is always available.

### Flow B: build a model together

1. A user chooses a modelling tool from the toolbar.
2. The user places or connects an entity on the canvas.
3. The local UI renders the optimistic change immediately.
4. The operation is persisted and broadcast with a server revision.
5. Other clients apply the operation; stale clients reconcile from a snapshot.
6. Selecting an entity opens its inspector and shows any current validation messages.

### Flow C: validate and simulate

1. The user opens `Check model` or `Simulate`.
2. Validation results are grouped by learner action: missing information, structural issue, equation issue, or simulation setting.
3. The user can jump from an issue to the affected graph entity.
4. A valid model can be simulated with start time, end time, and delta.
5. A chart shows selected series, units if available, and a clear empty/error state.

### Flow D: request or receive help

1. The learner asks a question or reaches a policy evaluation point.
2. The system builds a structured intervention context from the current graph and project trace.
3. The policy returns one ladder action and target entity IDs.
4. If the action is `observe`, nothing interrupts the learner and the decision is only visible in an approved trace/research view.
5. Otherwise, the assistant presents a concise intervention anchored to the graph target.
6. The learner can continue, ask for more help, dismiss the message, or accept a scoped patch.
7. The resulting revision and learner response are logged.

## 9. Proposed architecture

This is the preferred target architecture. It is intentionally simpler than the existing client + Go server + Docker runtime.

### Application

- Next.js App Router with TypeScript.
- Route groups should keep the programme landing surface and product surface separate, for example `app/(marketing)/page.tsx`, `app/(studio)/studio/page.tsx`, and `app/(studio)/studio/[sessionId]/page.tsx`.
- Keep the landing site mostly server-rendered/static and keep browser-only canvas code inside the studio project route.
- Client-only React Flow modelling canvas (`@xyflow/react`) adapted from the existing Simfella interaction model. The canvas should be dynamically loaded where required to avoid server-rendering browser-only code.
- React state for the current prototype's transient editor state, optimistic graph state, selection, camera, and UI state; introduce Zustand only if the editor grows beyond that boundary.
- shadcn/ui components for dialogs, fields, buttons, tabs, tooltips, toasts, and accessible primitives.
- Tailwind CSS 3.4 as the initial styling baseline so the InsForge integration guidance and shadcn configuration stay predictable. Do not mix Tailwind v3 and v4 conventions in the same migration.
- Keep the graph domain model and operation logic independent from React components.

### Backend and hosting

- InsForge Database for projects, tasks, model snapshots, operations, intervention events, and consented study traces.
- InsForge Realtime for model-operation broadcast, presence, cursors, and connection state.
- InsForge Auth when persistent identities or facilitator access are needed; allow pseudonymous study identities where the study design permits it.
- InsForge Storage only for deliberate artefacts such as exported models or attachments, with access rules defined before upload flows are built.
- Server-only InsForge Functions or Next.js server routes for privileged AI calls and other secrets. Never expose an admin key or LLM provider key to the browser.
- Local prototype AI: use a server-only `/api/intervention` route with Ollama and a low-resource model such as `llama3.2:latest`. The policy selects the intervention action; Ollama phrases only the approved action. An explicit deterministic fallback is required when the local model is unavailable or its output fails validation.
- Preferred hosting: use InsForge hosting if it supports the chosen Next.js deployment shape for the project. If not, host the Next.js app on the smallest compatible Next.js host while keeping the backend in InsForge. Confirm this in a short deployment spike before committing the team.
- Docker and the Go server are not part of the new runtime target. Keep the old implementation only as migration reference until its behavior has been ported and tested.

### Collaboration model

Use a server-authoritative append-and-broadcast model rather than persisting cursors or polling full graphs.

Suggested tables:

| Table | Purpose |
| --- | --- |
| `sessions` | Project identity, owner, task, current revision, lifecycle status |
| `session_members` | Participant/facilitator membership and role |
| `model_snapshots` | Periodic or current JSONB graph snapshot keyed by project and revision |
| `model_operations` | Append-only graph operation log with idempotency key and actor |
| `tasks` | Task instructions, rubric/reference metadata, time limit, study configuration |
| `intervention_events` | Policy decisions, generated messages, targets, response, and outcome |
| `study_events` | Consented de-identified event stream for analysis |

Suggested realtime channels:

- `session:{sessionId}:model` for accepted model operations and snapshot notices.
- `session:{sessionId}:presence` for ephemeral cursor, selection, and online state.
- `session:{sessionId}:assistant` for intervention delivery and acknowledgement state.

Do not write high-frequency cursor updates to the database. Do not poll an unbounded model list on an interval. Use named columns, bounded reads, and realtime subscriptions.

### Existing repo migration map

| Existing area | Keep or port into |
| --- | --- |
| `client/src/models/graph.ts` | `src/domain/graph/model.ts` |
| `client/src/models/operation.ts` | `src/domain/collaboration/operation.ts` |
| `client/src/stores/graph.ts` | `src/features/editor/state/graph-store.ts` |
| `client/src/stores/interaction.ts`, camera, cursor stores | `src/features/editor/state/` |
| `client/src/actions/graph.ts` | `src/domain/graph/commands.ts` with a persistence adapter |
| `client/src/views/graph/*`, `BoardView.tsx`, controllers | `src/features/editor/canvas/` as client components |
| `client/src/components/ui/*` and `components.json` | shadcn/ui components under `src/components/ui/` |
| `client/src/utils/loop.ts`, validation, display helpers | `src/domain/graph/` and `src/domain/validation/` |
| `client/src/views/simulate/*`, `server/sim/*` | Pure TypeScript simulator plus a server-side route/function |
| `client/src/sync/socket.ts`, `server/room/*`, `server/ws/*` | InsForge Realtime adapter with snapshot/revision reconciliation |
| `Dockerfile`, `Makefile`, `server/go.mod` | Migration reference only; remove from the target runtime after parity is verified |

## 10. Data and event contracts

Every persisted event should be versioned. The following is a shape, not a final database migration.

```ts
type ModelOperation = {
  operationId: string;
  sessionId: string;
  actorId: string;
  clientId: string;
  baseRevision: number;
  serverRevision?: number;
  type: "node/add" | "node/update" | "node/delete"
    | "edge/add" | "edge/update" | "edge/delete"
    | "stock/add" | "stock/update" | "stock/delete"
    | "cloud/add" | "cloud/update" | "cloud/delete"
    | "flow/add" | "flow/update" | "flow/delete"
    | "loop/add" | "loop/update" | "loop/delete";
  payload: Record<string, unknown>;
  occurredAt: string;
  schemaVersion: number;
};

type InterventionContext = {
  sessionId: string;
  taskId: string;
  studyCondition: "conventional" | "reactive" | "autonomous";
  modelRevision: number;
  targetIds: string[];
  diagnostic: Record<string, unknown> | null;
  issueAgeMs: number;
  inactivityMs: number;
  recentProgress: Record<string, unknown>;
  priorSimilarEvents: Record<string, unknown>[];
  priorAssistance: Record<string, unknown>[];
  taskContext: Record<string, unknown>;
  policyVersion: string;
};
```

The policy response should be structured and constrained:

```ts
type InterventionDecision = {
  action: "observe" | "metacognitive_prompt" | "socratic_question"
    | "targeted_hint" | "explanation" | "direct_correction";
  targetIds: string[];
  reasonCodes: string[];
  cooldownMs: number;
  policyVersion: string;
};

type StudyAssignment = {
  sessionId: string;
  participantCode: string;
  condition: "conventional" | "reactive" | "autonomous";
  configRevision: number;
  updatedAt: string;
  updatedBy: string;
};
```

The LLM receives only the structured context and selected action needed to phrase the intervention. Its response must include target IDs, learner-facing message, and an optional scoped patch proposal. It must be rejected if it changes the selected action, targets unrelated entities, or proposes a complete model.

`StudyAssignment` is the production shape for facilitator routing. The current `/admin` prototype stores a reduced local version without authentication; production must add facilitator identity, revision checks, RLS, and an audit event before assignments can route participants across devices.

## 11. Success measures

### Product health

- At least 95% of accepted operations reach connected peers within 500 ms in the study environment.
- Reconnect recovery loses no server-confirmed edits.
- 90% or more of pilot participants can create or open a project and complete the starter modelling task without facilitator intervention.
- Simulation and validation errors are actionable enough that participants can identify the affected entity.

### Research instrumentation

Capture, subject to consent and approved protocol:

- final model quality: relevant variables, causal-link and polarity correctness, feedback-loop quality, stock-and-flow correctness, equation validity, completeness;
- systems reasoning: model-behaviour explanations, feedback mechanisms, leverage points, Behaviour Over Time predictions, and transfer performance;
- process: independent recovery, time to recovery, intervention count and level, escalation sequences, help requests, revisions after interventions, and self-reported reliance;
- review: whether sampled autonomous interventions were judged necessary in context.

These are measurement capabilities, not promises of results.

## 12. Delivery plan

### Phase 0 - alignment and migration spike

- Agree on the graph JSON and operation schema.
- Confirm Next.js, React Flow, shadcn, Tailwind 3.4, and InsForge hosting feasibility.
- Port graph and simulation tests before changing behavior.
- Decide whether the final app is a monolith or a Next.js app plus InsForge Functions.

### Phase 1 - single-user parity

- Build the public UTC2704 landing site at `/` and the `/studio` entry route with shared navigation.
- Port canvas, graph commands, inspector, validation, simulation, import/export, and the core shadcn UI.
- Remove the Vite-specific environment and server assumptions.
- Make the local workflow one command with no Docker or Go requirement.

### Phase 2 - persisted collaboration

- Add projects, members, snapshots, operation log, InsForge Realtime, presence, reconnect, and conflict handling.
- Add test fixtures for two clients and stale revisions.

### Phase 3 - grounded tutor and reactive support

- Add task context, model-grounded questions, intervention ladder, scoped patch preview, and reactive condition.
- Add facilitator study-condition assignment, pseudonymous participant codes, consent boundaries, and trace export scaffolding.
- Add consent, trace schema, export, and facilitator review basics.

### Phase 4 - autonomous research condition

- Implement feature-flagged event triggers, policy classifier adapter, cooldowns, and `observe` behavior.
- Freeze policy and feature versions before the main evaluation.
- Add reviewer annotation/replay tools and final study dashboards only after the core learning flow is stable.

## 13. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Concurrent edits corrupt or silently overwrite a model | Append operations with idempotency keys, base/server revisions, snapshot reconciliation, and two-client tests |
| Porting the canvas to Next.js creates SSR issues | Keep the canvas client-only and dynamically loaded; leave domain code framework-independent |
| InsForge hosting cannot serve the desired Next.js shape | Time-box the spike; use a compatible Next.js host with InsForge as the backend if needed |
| Autonomous AI interrupts productive struggle | Make `observe` first-class, add cooldowns, require evidence thresholds, log every decision, and review sampled episodes |
| LLM gives an answer that exceeds the policy | Constrain structured context/output, validate target IDs and action, and reject unscoped patches |
| Trace collection creates privacy or ethics risk | Obtain consent, minimise identifiers, separate participant identity from event data, define retention, and expose export/delete controls where approved |
| Simulation parity drifts during Go-to-TypeScript migration | Preserve fixtures and golden results from the existing simulator before porting |
| UI becomes visually busy as features accumulate | Follow `design.md`, keep panels contextual, and use motion only to explain state |

## 14. Open decisions

- Final product name and whether the existing Simfella name is retained.
- Whether local individual identities or InsForge Auth accounts are the default for participants.
- InsForge hosting support for the selected Next.js deployment mode.
- Exact realtime conflict strategy if two operations edit the same field at once.
- Reference model/rubric format and who owns the first task pack.
- LLM provider, model, cost budget, retention policy, and approved data boundary.
- Whether the autonomous policy classifier is trained inside this repo or consumed as a versioned service artefact.
- Whether the editor should support a single combined graph view or explicit CLD/SFD modes in the first study.

## 15. References

- Research source: `UTC2704 Research Proposal.pdf`, provided with this task. Relevant sections: Project 2, Proposed Methodology, intervention ladder, three-condition experiment, and Combined Vision.
- Existing implementation: [github.com/leslieyip02/vensim](https://github.com/leslieyip02/vensim), inspected at the `main` branch for the migration map.
- Existing implementation name: Simfella.
