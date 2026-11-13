# UTC2704 Kelger User-Experience Pilot — Product Requirements Document

**Status:** Draft v3 — revised research direction; protocol awaiting supervisor approval

**Product:** Kelger

**Team:** Three members
**Focus:** Usability and user experience of systems modelling, not learning outcomes

## 1. Purpose and research boundary

Build and evaluate a dependable browser-based tool for creating causal-loop diagrams (CLDs), stock-and-flow diagrams (SFDs), and simulations.

This revision supersedes the three-group AI-access comparison. There are no control, external-AI, or integrated-AI participant groups, no random condition assignment, and no learning-gain hypotheses or pre/post learning tests in the current scope.

Kelger has no AI assistant. The integrated AI guide, which had been built but kept hidden, was removed from the product in November 2026 (UI, `/api/intervention`, providers and the admin global pause). Every participant uses the same modelling tool; feedback comes from deterministic diagnostics and simulation issues.

The proposal, recruitment details, instruments and analysis plan require supervisor approval. Do not treat this draft as consent to collect additional personal data or as an approved experiment.

## 2. Draft research question and motivation

> How usable and satisfactory is Kelger for creating, editing and simulating systems models, and where do users encounter friction?

Motivation: modelling combines spatial editing, equations, simulation controls and interpretation of results. A reliable engine and understandable interface are necessary before evaluating the experience. Identify confusing controls, errors, recovery problems and unnecessary effort, then prioritise fixes.

## 3. Proposed methodology — not yet approved

- A small formative usability pilot, provisionally about five participants and two iterative rounds.
- Everyone uses the same released feature set within each round. No AI-access groups or separate-window ChatGPT condition.
- Use a consistent task script covering account access, project creation, diagram editing, equation entry, simulation, comparison and saving/reopening.
- Observe task completion and breakdowns, collect task time and brief ease-of-use feedback, then conduct a short interview. A standard usability questionnaire may be proposed, but the exact instrument and scoring must be approved before implementation.
- Fix prioritised issues between rounds. Record build, task and protocol versions and whether participants return.
- Repeated participants bring familiarity effects. Do not interpret a faster second round as proof that the UI caused an improvement.
- Hold collaboration arrangements constant, or document explicitly which collaboration workflow is being tested.

No participant-level or round-level data collection is automatically enabled by this PRD.

## 4. Measures and analysis

Proposed UX measures:

- Task completion: completed, completed with help, or not completed, using predefined criteria.
- Task time, recoverable errors, requests for help, and observed points of confusion.
- Ease of use, perceived effort, satisfaction and confidence in the interface.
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
- Use structured diagnostics with codes, severity and node/link IDs. The Issues panel is available to everyone.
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

## 8. AI assistance (removed)

The integrated AI guide is out of scope and has been removed from the code. Do not add an LLM feature without an explicit request, a revised PRD and an approved data-handling plan.

- Historical data stays readable: `guide_request` research events, the `studio_assistance_*` tables and RPCs, and legacy condition values remain in the database for export compatibility.
- `migrations/20261113123818_retire-ai-assistance.sql` (applied 2026-11-13) blocks the assistance functions and disables the `kelger:assistance` channel without deleting rows. Dropping the tables would be a separate, destructive migration needing its own approval.
- Chats previously saved in a browser's local storage are no longer read or shown; the app does not delete them.

## 9. Admin and analytics implementation boundary

The current admin UI must:

- List authorised projects across accounts, with bounded pagination and realtime refresh.
- Provide an admin-only, paginated account roster and project activity view using existing account, saved-operation and consented simulation records. Do not present this historical activity as live online presence, system performance benchmarks, or measured usability.
- Remove study-group selectors and assessed learning-score forms.
- Show a single operational totals column, not three condition columns.
- Show project creator, creation date, access, latest editor and recent activity. Do not show task versions, recording status, or saved-edit totals in the admin interface.
- Show UX survey/task-evaluation collection as not yet implemented, pending the approved protocol.

Compatibility: existing `no_ai`, `external_ai` and `integrated_ai` values may remain in historical storage, migrations and exports. They are retired group labels, not current entitlements. They decide nothing in the current product.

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
- UI owner: improve interface/workflows alongside logic fixes.
- Elkan: draft the research question, motivation, methodology and budget, and identify features/data needed for the UX evaluation.
- Gerald and the UI owner review the proposal, then send it to Prof Nav.
- Continue the interim report after approval. Document changes to the protocol/build between pilot rounds.

## 12. Budget and open decisions

No AI provider budget is needed now that the assistant has been removed. Hosting, database, taxes/credit fees and participant compensation are budgeted separately.

Still to approve: final research question, task script, participant number, returning/new participants, session duration, questionnaire, observation rubric, consent/retention and round-level data schema.

## 13. Acceptance checks

- No current admin group assignment or learning-score comparison is visible.
- The Studio shows no assistant, chat panel or AI highlight, and the app exposes no AI route.
- Diagnostics and simulations work for every user.
- No historical outcomes or database records are deleted by the pivot or by removing the assistant.
- UX metrics distinguish measured data, historical activity and not-yet-collected responses.
- Typecheck, lint, relevant tests and build pass; server/live behavior not tested is explicitly reported.
