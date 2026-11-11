# UTC2704 Kelger User-Experience Pilot — Product Requirements Document

**Status:** Draft v3 — revised research direction; protocol awaiting supervisor approval

**Product:** Kelger

**Team:** Three members
**Focus:** Usability and user experience of systems modelling, not learning outcomes

## 1. Purpose and research boundary

Build and evaluate a dependable browser-based tool for creating causal-loop diagrams (CLDs), stock-and-flow diagrams (SFDs), and simulations.

This revision supersedes the three-group AI-access comparison. There are no control, external-AI, or integrated-AI participant groups, no random condition assignment, and no learning-gain hypotheses or pre/post learning tests in the current scope.

All authorised users have the same assistant eligibility by default. Assistant availability is a product-wide release/operations setting, not a research treatment. The assistant remains temporarily hidden and its endpoint disabled through `ASSISTANT_FEATURE_ENABLED = false` in `src/lib/product-features.ts`. Keep the implementation and saved chats; do not re-enable it without an explicit release request. When released, the admin can pause it globally for budget or availability reasons.

The proposal, recruitment details, instruments and analysis plan require supervisor approval. Do not treat this draft as consent to collect additional personal data or as an approved experiment.

## 2. Draft research question and motivation

> How usable and satisfactory is Kelger for creating, editing and simulating systems models, and where do users encounter friction?

When the assistant is enabled for everyone, the evaluation may also examine whether its responses are understandable, relevant and useful within the workflow. This is a usability question, not a causal claim about learning improvement or AI superiority.

Motivation: modelling combines spatial editing, equations, simulation controls and interpretation of results. A reliable engine and understandable interface are necessary before evaluating the experience. Identify confusing controls, errors, recovery problems and unnecessary effort, then prioritise fixes.

## 3. Proposed methodology — not yet approved

- A small formative usability pilot, provisionally about five participants and two iterative rounds.
- Everyone uses the same released feature set within each round. No AI-access groups or separate-window ChatGPT condition.
- Use a consistent task script covering account access, project creation, diagram editing, equation entry, simulation, comparison and saving/reopening.
- Include assistant tasks only when it is actually available; record its release state and model/provider for each round.
- Observe task completion and breakdowns, collect task time and brief ease-of-use feedback, then conduct a short interview. A standard usability questionnaire may be proposed, but the exact instrument and scoring must be approved before implementation.
- Fix prioritised issues between rounds. Record build, task and protocol versions and whether participants return.
- Repeated participants bring familiarity effects. Do not interpret a faster second round as proof that the UI or assistant caused an improvement.
- Hold collaboration arrangements constant, or document explicitly which collaboration workflow is being tested.

No participant-level or round-level data collection is automatically enabled by this PRD.

## 4. Measures and analysis

Proposed UX measures:

- Task completion: completed, completed with help, or not completed, using predefined criteria.
- Task time, recoverable errors, requests for help, and observed points of confusion.
- Ease of use, perceived effort, satisfaction and confidence in the interface.
- Assistant clarity/relevance/usefulness when available, separate from correctness checks.
- Qualitative issues: affected workflow, severity, frequency, evidence and proposed fix.

Report sample sizes, missing responses, descriptive results and recurring themes. Project counts are not participant counts; multiple projects from one person are not independent users. Telemetry is contextual evidence, not a usability score or proof of learning.

Do not repurpose historical pre-test, post-test, model-quality, sensitivity-reasoning or delay-reasoning scores as UX ratings. Preserve them only as historical records.

## 5. Product surfaces

- `/`: public UTC2704 programme/product introduction, never a duplicate dashboard.
- `/studio`: authenticated project list and modelling workspace.
- `/admin`: the single admin-only cross-account project and account review page, with its activity indicators.
- There is no learner-facing analytics page; `/account/analytics` and `/admin/analytics` redirect admins to `/admin`. Activity indicators stay operational, not an assessment of learning.

Admin access remains enforced by the database-backed admin identity and server route guards. Non-admins must not see admin links. Other owners' private projects remain read-only for admin review unless a separate permission change is explicitly requested.

## 6. Required modelling experience

- Preserve nodes/variables, stocks, clouds, flows, causal arrows and loops.
- Add, move, edit and delete efficiently; batch grouped moves/deletes and preserve undo/reconciliation behavior.
- Flow connections have editable names, rate equations and units. Stocks have initial values and units.
- Keep the canvas primary; preserve pan/zoom and use the visible viewport when placing nodes.
- Use structured diagnostics with codes, severity and node/link IDs. The Issues panel is available to everyone, independently of assistant availability.
- Provide helpful inline errors and accessible shadcn controls, not native browser validation popups.
- Save projects privately by default, preserve creator information, and support reopening and authorised realtime collaboration.

## 7. Simulation contract

Simulation correctness is a prerequisite for UX testing, not something to trade off for presentation.

- Keep the layered implementation: `equation.ts` → `sim-model.ts` → `sim-engine.ts` → `simulation.ts` → `simulation-runs.ts`.
- Use the existing deterministic Euler engine and configurable initial time, final time, time step, save interval and time unit.
- Preserve units/dimensions validation, supported functions, lookup/step behavior and delay semantics documented in `docs/sfd-functions.md`.
- Return structured `SimulationIssue` records with code, severity, message, element IDs and relevant equation/time.
- Support baseline, parameter and delay runs; distinguish lines and provide tooltip values, playback and step/time navigation.
- A stock accumulates inflows and subtracts outflows. Invalid models must show actionable problems, not fabricated results.
- Run summaries retain run ID, kind, changed variable/value, model revision, timestamp, stock and metrics such as initial/final/min/max, peak time, net change, overshoot and turning points.
- Keep the `inventory-v1` fixture and its equations stable. Changes require a new task/model version; they are not implied by the research pivot.
- Retain and extend existing graph and simulation tests.

## 8. Assistant contract

The assistant is retained, temporarily hidden, and eventually shared by all users. No per-user or per-project AI treatment selection.

- The browser sends the question, bounded chat context, model JSON and simulation summaries to server-only `/api/intervention`.
- Server-side diagnostics and target validation ground replies. Keep task keys server-only.
- Keep the existing prompt, tool/JSON response format, leak check and neutral unavailable response unless a separate request changes them. A UX study does not silently authorise answer-key disclosure or model editing.
- The assistant can explain and highlight; it never silently edits the model. Any future model-changing suggestion requires explicit acceptance.
- Keep provider credentials server-only. Planned Gemini 3.6 Flash through OpenRouter is a configuration/integration decision, not a claim that it is deployed.
- Preserve full local IndexedDB history, history search, message deletion and clear-chat confirmation.
- Working context uses a 16,000 estimated-token app budget; compact at 80% or the turn-count safeguard, preserve six recent turns, and never delete originals merely because context is compacted.
- Display “Optimizing the conversation” with accessible shimmer during compaction. Enter sends; Shift+Enter creates a newline.
- Hiding, pausing or releasing the assistant must not erase existing conversations.

## 9. Admin and analytics implementation boundary

The current admin UI must:

- List authorised projects across accounts, with bounded pagination and realtime refresh.
- Provide an admin-only, paginated account roster and project activity view using existing account, saved-operation and consented simulation records. Do not present this historical activity as live online presence, system performance benchmarks, or measured usability.
- Remove study-group selectors and assessed learning-score forms.
- Show a single operational totals column, not three condition columns.
- Show project creator, creation date, access, latest editor and recent activity. Do not show task versions, recording status, or saved-edit totals in the admin interface.
- Do not expose assistant-access controls in the admin console for this pilot.
- Show UX survey/task-evaluation collection as not yet implemented, pending the approved protocol.

Compatibility: existing `no_ai`, `external_ai` and `integrated_ai` values may remain in historical storage, migrations and exports. They are retired group labels, not current entitlements. The existing assistant wire/storage value `integrated_ai` is used uniformly for current sessions. Old assignments must not restrict access when the assistant is released.

The current aggregate RPC still has the legacy name `studio_compare_groups`. The UX view pools only additive operational counts and omits learning measures and group-level distinct-owner counts. Historical activity must be labelled; it is not automatically round-specific UX evidence. Do not rewrite old records, migrate old scores into survey results, or claim that a backend schema migration has occurred.

## 10. Persistence, privacy and research safety

- Use InsForge user-scoped clients, server-enforced project permissions and database-backed admin access.
- Store normalised project/node/edge rows, indexed project references, idempotent operations and server-authoritative revisions. See `docs/persistence.md`.
- Realtime carries invalidation/presence, not unbounded polling. Preserve reconnection and optimistic-edit reconciliation.
- Keep auth refresh tokens httpOnly and keys out of client bundles.
- Recording remains consent-gated. Decide retention, export, pseudonymous participant IDs and deletion rules before collecting new UX responses.
- Keep operational project metadata separate from participant-level UX records.
- New UX instruments, round identifiers or backend behavior require an explicit versioned migration and test path.
- Preserve historical data and frozen fixtures. Never present proposed outcomes as completed findings.

## 11. Responsibilities and approval sequence

- Gerald: fix simulation logic and implement the agreed simulation-related requests.
- UI owner: improve interface/workflows alongside logic fixes; keep assistant hidden until release is explicitly approved.
- Elkan: draft the research question, motivation, methodology and budget, and identify features/data needed for the UX evaluation.
- Gerald and the UI owner review the proposal, then send it to Prof Nav.
- Continue the interim report after approval. Document changes to the protocol/build between pilot rounds.

## 12. Budget and open decisions

Provisionally budget US$10 for assistant usage for five participants across two rounds; this is a planning allowance, not a guaranteed charge. Recheck current provider pricing and measure actual token use before testing. Hosting, database, taxes/credit fees and participant compensation are separate.

Still to approve: final research question, task script, participant number, returning/new participants, session duration, questionnaire, observation rubric, assistant release date/configuration, consent/retention and round-level data schema.

## 13. Acceptance checks

- No current admin group assignment or learning-score comparison is visible.
- All users resolve to the same assistant eligibility even if legacy records say otherwise.
- Assistant stays hidden and requests blocked while the release switch is off; project permissions and global pause remain enforced when enabled.
- Diagnostics and simulations work without assistant access.
- No historical outcomes or chat records are deleted by the pivot.
- UX metrics distinguish measured data, historical activity and not-yet-collected responses.
- Typecheck, lint, relevant tests and build pass; server/live behavior not tested is explicitly reported.
