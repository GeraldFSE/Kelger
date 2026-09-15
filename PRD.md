# UTC2704 Simfella AI Integration Study - Product Requirements Document

**Status:** Draft v2
**Working title:** Simfella Learning Studio
**Team:** 3 members
**Delivery window:** 2 weeks
**Audience:** Undergraduate students learning Systems Thinking (ST) and System Dynamics (SD)

## 1. Purpose and boundary

This PRD replaces the earlier reactive-versus-autonomous intervention study. It defines a controlled comparison of three levels of AI integration:

1. Collaborative Simfella without AI.
2. The same tool with external ChatGPT access.
3. The same tool with integrated, model-aware AI and visual highlighting.

The prototype supports a pilot study. It must not present hypotheses or pilot observations as proven learning outcomes.

## 2. Research basis and gap

Earlier Simfella research compared its simpler UI, real-time collaboration and guided debugging with Vensim. This project holds those features constant instead of repeating that comparison.

Justin Cheong's Socratic EduLLM study reported promising within-session gains in variable and feedback-loop identification. Its report also identified the absence of a comparison group as a limitation and recommended comparing a specialised Socratic LLM, a generic LLM and a control. This project directly operationalises that recommendation.

The remaining gap is whether integrated, model-aware AI creates value beyond simply giving students ordinary ChatGPT access.

## 3. Research question

> **How does the level of AI integration in a collaborative system dynamics modelling tool affect students' learning outcomes and modelling performance?**

| Condition | Experience | Purpose |
| --- | --- | --- |
| `no_ai` | Collaborative Simfella without AI | Establish baseline performance |
| `external_ai` | Same tool plus ChatGPT in a separate window | Measure the effect of generic AI access |
| `integrated_ai` | Same tool with model-aware AI and node/link highlighting | Measure the added effect of integration and visual grounding |

Only `no_ai` is the control condition. The other two are experimental conditions.

## 4. Hypotheses

- **H1:** Either form of AI assistance improves modelling performance compared with no AI.
- **H2:** Integrated AI improves modelling performance compared with external ChatGPT.
- **H3:** Integrated AI helps students identify and correct errors more accurately and efficiently.
- **H4:** Integrated AI users perform better on an individual no-AI post-test.
- **H5:** Integrated AI users report greater usefulness and lower cognitive load.

## 5. Product summary

Simfella Learning Studio is a collaborative browser-based environment for constructing, debugging and simulating a System Dynamics model.

The study prototype provides:

- one controlled inventory-system task;
- identical modelling and collaboration tools across conditions;
- sensitivity analysis through parameter variation;
- delay analysis through delay variation;
- overlaid simulation graphs;
- condition-specific AI access;
- structured diagnostics and likely-mistake detection surfaced in a live Issues panel;
- integrated AI grounded in live model state and chat history, asked for one useful step per turn;
- visual node/link highlighting;
- consented event logging and de-identified export.

The core product principle is:

> Make systems reasoning visible, testable and discussable without completing the reasoning for the learner.

## 6. Experimental design

Whole collaborative teams will be randomly assigned to one condition.

All conditions must use the same:

- starter model and task;
- editor and collaboration features;
- validation and simulation features;
- sensitivity and delay controls;
- instructions, tutorial and time limit;
- pre-test and post-test.

The only manipulated variable is the level of AI integration.

### 6.1 Planned comparisons

| Comparison | What it tests |
| --- | --- |
| `external_ai` vs `no_ai` | Whether ordinary ChatGPT access helps |
| `integrated_ai` vs `no_ai` | Whether integrated AI helps |
| `integrated_ai` vs `external_ai` | Whether live context and visual grounding add value beyond ordinary ChatGPT |

The final comparison is the study's primary contribution.

### 6.2 External ChatGPT boundary

For the first pilot, participants in the external AI condition may ask text-based questions but may not upload the model file or screenshots.

Otherwise, the external-AI condition could partially reproduce the integrated condition's access to visual model context.

Participants should record or export their external AI interactions where feasible. This restriction must be reported as a limitation because it may not fully represent how students ordinarily use ChatGPT.

## 7. Two-week MVP scope

### 7.1 P0 — required

- One inventory-system model and task pack.
- Existing collaborative editing retained.
- Three feature-flagged conditions in one application.
- Parameter and delay controls.
- Multiple deterministic simulation runs.
- Overlay graph comparison.
- Structured diagnostics with element IDs and task-key mistake detection.
- Integrated AI with structured live context, chat history, and a thin leak check.
- Validated node/link highlighting.
- Pre-test, post-test and scoring rubric.
- Research event logging and export.

### 7.2 P1 — only after P0 is stable

- Facilitator condition-assignment page.
- Automated rubric assistance.
- AI interaction review timeline (the local guide trace and its JSON export exist; the review UI does not).
- In-app participant survey.

### 7.3 Non-goals

- Full Vensim parity.
- Arbitrary Vensim file import.
- Multiple case studies.
- Complete-model generation.
- Autonomous intervention timing as another experimental factor.
- Custom model training.
- Production-scale analytics.
- A full backend migration unless essential to the pilot.

## 8. Learning task

The pilot will use one inventory-control model so that sensitivity and delays can be studied in the same system.

Suggested elements include:

- customer demand;
- inventory stock;
- fulfilment outflow;
- order rate;
- target inventory;
- delivery delay;
- inventory adjustment loop.

The equations, initial values and assessed parameter ranges must be frozen before the study.

Pilot tests must confirm that the selected changes create visible and interpretable differences in the simulation graphs.

## 9. Sensitivity analysis

Sensitivity analysis means changing a parameter and examining how strongly the system's behaviour changes.

### 9.1 Learner task

Students must:

1. Predict which parameter will have the strongest effect.
2. Test at least three values while holding other values constant.
3. Compare the simulation runs.
4. Identify the most influential parameter.
5. Explain the result using model structure and feedback.

### 9.2 Product requirements

- **P0 `SENS-01`:** A learner can select an approved parameter.
- **P0 `SENS-02`:** A learner can test at least three parameter values.
- **P0 `SENS-03`:** Each run records the parameter, value, model revision and timestamp.
- **P0 `SENS-04`:** Results can be overlaid on one labelled time-series graph.
- **P0 `SENS-05`:** A learner can save an initial prediction and final explanation.
- **P0 `SENS-06`:** All three conditions expose identical sensitivity controls.
- **P0 `SENS-AI-01`:** Integrated AI receives the tested values and simulation summaries.
- **P0 `SENS-AI-02`:** Integrated AI may highlight relevant parameters, nodes or feedback links.
- **P0 `SENS-AI-03`:** Integrated AI gives one guided step at a time (where to look, then what is wrong there) instead of revealing the assessed conclusion.
- **P0 `SENS-AI-04`:** The learner must make an initial attempt before receiving stronger guidance.

### 9.3 Sensitivity scoring rubric

| Criterion | Marks |
| --- | ---: |
| Makes a reasonable prediction | 1 |
| Varies parameters systematically | 1 |
| Interprets the graphs accurately | 2 |
| Identifies the influential parameter | 1 |
| Connects behaviour to model structure | 2 |
| **Total** | **7** |

## 10. Delay analysis

Delay analysis means changing the time between an action and its effect, then examining resulting behaviour such as overshoot, oscillation or slow adjustment.

### 10.1 Learner task

Students must:

1. Predict how a longer delivery delay will affect inventory.
2. Simulate at least three delay values.
3. Compare the output graphs.
4. Identify the resulting change in behaviour over time.
5. Explain how the delay interacts with the feedback structure.

Suggested values are 1, 3 and 5 time units, subject to pilot testing.

### 10.2 Product requirements

- **P0 `DELAY-01`:** A learner can change the approved delay value.
- **P0 `DELAY-02`:** The simulator applies delays consistently and deterministically.
- **P0 `DELAY-03`:** Each run records the delay, model revision and timestamp.
- **P0 `DELAY-04`:** Multiple delay runs can be overlaid on one labelled graph.
- **P0 `DELAY-05`:** A learner can save an initial prediction and final explanation.
- **P0 `DELAY-06`:** All three conditions expose identical delay controls.
- **P0 `DELAY-AI-01`:** Integrated AI receives the tested delay values and simulation summaries.
- **P0 `DELAY-AI-02`:** Integrated AI may highlight the delay and related feedback-loop elements.
- **P0 `DELAY-AI-03`:** Integrated AI prompts observation and explanation before providing stronger help.
- **P0 `DELAY-AI-04`:** The learner must attempt an explanation before receiving stronger guidance.

### 10.3 Delay scoring rubric

| Criterion | Marks |
| --- | ---: |
| Makes a reasonable prediction | 1 |
| Manipulates the delay correctly | 1 |
| Identifies the changed behaviour | 2 |
| Connects the delay to feedback structure | 2 |
| Provides a justified conclusion | 1 |
| **Total** | **7** |

## 11. Modelling and collaboration requirements

- **P0 `MOD-01`:** Users can add, move, edit and delete task-relevant variables, stocks, flows and links.
- **P0 `MOD-02`:** Links support polarity and labels.
- **P0 `MOD-02a`:** The Flow tool creates a rate connection between stocks and clouds; the rate name, equation and units are edited on the connection rather than as a standalone flow node.
- **P0 `MOD-03`:** Equations, parameters and initial values are editable.
- **P0 `MOD-04`:** The tool validates missing equations, invalid links and incomplete stock-flow structures.
- **P0 `MOD-04a`:** Validation produces structured diagnostics (`code`, `severity`, `message`, `nodeIds`, `linkIds`) so each issue can be selected and highlighted on the canvas from the Issues panel; the same diagnostics ground integrated AI targets.
- **P0 `MOD-05`:** Users can run simulations over a configured time range (`INITIAL TIME`, `FINAL TIME`, `TIME STEP`, `SAVEPER`) with deterministic Euler integration; the supported function and delay set is documented in `docs/sfd-functions.md`.
- **P0 `MOD-06`:** Simulation errors identify the relevant model element as structured `SimulationIssue`s (code, severity, node/link IDs, variable, equation, time).
- **P0 `COL-01`:** Connected collaborators receive accepted graph edits in near real time.
- **P0 `COL-02`:** The interface displays collaborator presence.
- **P0 `COL-03`:** Reconnection restores all confirmed edits.
- **P0 `COL-04`:** Collaboration functionality is identical across all conditions.

## 12. Integrated AI requirements

The integrated assistant is distinguished by automatic access to the model state and visually grounded feedback.

It is not merely ChatGPT embedded inside a side panel.

- **P0 `AI-01`:** The assistant receives nodes, links, stocks, flows, equations, parameters and delays.
- **P0 `AI-02`:** The assistant receives the current revision, validation issues, recent changes and simulation summaries. Validation issues are the structured diagnostics from `MOD-04a`, recomputed server-side; the client may only add simulation-run errors. Recent changes are payload-free summaries (operation type, revision, element IDs, own/collaborator) of the last ten accepted operations.
- **P0 `AI-02a`:** Likely task-specific mistakes are detected against a server-only task key selected by `taskVersion`, in two stages inferred from the graph: causal-loop checks (key variables, signed arrows, a closed loop, a balancing loop, the delay) while the model has no stocks, then stock-and-flow checks (inventory stock, inflow, outflow, adjustment loop, delay). A completed causal loop yields a tip that the learner can represent inventory as a stock. The key is never sent to the browser or included verbatim in a prompt.
- **P0 `AI-03`:** The assistant receives the current task stage and learner prediction.
- **P0 `AI-04`:** The assistant returns one useful step at a time instead of a completed model, with the recent chat history (newest six turns) supplied so follow-ups build on earlier replies. It may answer general Systems Thinking questions briefly when they are not requests for the task's answer key. The prompt supplies the two most useful current findings (task-key findings ranked first), asks the model to paraphrase them and name elements by label, quotes the guide's previous reply so follow-ups do not repeat, and includes each element's short learner note and a one-line model summary. (MVP: a single fixed system prompt, version `mvp-chat-v3`; no deterministic escalation ladder, so `SENS-AI-04`/`DELAY-AI-04` rely on the prompt and the facilitator script rather than a code gate.)
- **P0 `AI-05`:** The assistant returns the node or link IDs its message is about, chosen by the model from the submitted graph and validated server-side. With a provider that supports function calling (Gemini), it does so by calling a `highlight_elements` tool with the message, the ids, and a one-clause reason; other providers return the ids as JSON fields. The tool cannot edit the model.
- **P0 `AI-06`:** Referenced model elements are highlighted in the interface with a monochrome halo (ink outline and soft glow that fades in; static under reduced motion) plus a text tag, listed by name in the guide panel, and can be focused on the canvas on request.
- **P0 `AI-07`:** The assistant cannot silently alter the model.
- **P0 `AI-07a`:** Every provider reply passes a thin leak check before it reaches a learner: no written-out equation, no numbered list of steps, and no required task link or task equation shape. A rejected reply is not retried; it returns the neutral unavailable error (`AI-10`) whose body carries the failure `stage` and `detail` for the trace, never for the learner.
- **P0 `AI-07b`:** The provider returns structured JSON (`message`, `highlightNodeIds`, `highlightLinkIds`); highlight IDs that do not exist in the submitted model are discarded.
- **P0 `AI-08`:** Invalid or stale target IDs are rejected.
- **P0 `AI-09`:** AI prompts, responses, targets and timestamps are logged with consent. The current prototype records each guide turn locally (`src/lib/guidance-trace.ts`): condition, task version and stage, trigger, model revision, prompt version, whether the question asked for the answer outright, highlights, learner question, delivered message, outcome (`delivered` or `unavailable` with failure stage), provider and model, and timestamp. It stores no prompt bodies, names or emails, is bounded to 200 entries per project, and is exported only by the facilitator action `Export guide trace` in the studio menu. Moving it to consented, de-identified InsForge research events is a backend task.
- **P0 `AI-10`:** If the AI is unavailable, the tool displays a neutral error and does not provide hidden substitute assistance.
- **P0 `AI-12`:** The integrated guide's live view displays the newest twelve turns. A searchable History view exposes the full locally retained project transcript with timestamps and pagination. Working context automatically compacts older messages at 80% of a 16,000 estimated-token app budget (or the 128-turn safety cap), retaining six recent messages and bounded historical excerpts. A labelled estimated-usage ring includes the model and reply reserve. Compaction never deletes transcript messages or edits the model. See `docs/assistant-history.md`; this supersedes the earlier six-turn-only context rule in `AI-04`. Chat is never shown in `no_ai` or `external_ai`.
- **P0 `AI-11`:** Direct requests for the system diagram's answer key are answered with the next thing to check, per the system prompt; the leak check stops a full equation, a step list, or the assessed structure from being returned, and such requests are flagged in the trace for analysis.

~~~ts
type IntegratedAIResponse = {
  message: string;
  highlightNodeIds: string[];
  highlightLinkIds: string[];
  source: "openai" | "gemini" | "ollama";
  model: string;
};
~~~

`highlightNodeIds` and `highlightLinkIds` are validated server-side against the submitted model and again client-side against the live model; an element deleted after the reply drops out of the highlight immediately. `source` and `model` record which provider produced the text for the study trace.

## 13. Study and model contracts

~~~ts
// MVP guide request (src/lib/guide.ts): question + chat history + live model in; message + highlight IDs out.
type GuideRequest = {
  sessionId: string;
  condition: StudyCondition;
  trigger: "request" | "simulation";
  taskVersion?: string;
  question?: string;
  history: Array<{ role: "user" | "assistant"; content: string }>; // newest 6 turns
  nodes: Record<string, unknown>[];
  links: Record<string, unknown>[];
  learnerPrediction?: string;
  simulationRuns?: SimulationRunSummary[];
};

type StudyCondition =
  | "no_ai"
  | "external_ai"
  | "integrated_ai";

type StudyAssignment = {
  sessionId: string;
  teamId: string;
  condition: StudyCondition;
  taskVersion: string;
  assignedAt: string;
};

type ModelContext = {
  sessionId: string;
  revision: number;
  nodes: Record<string, unknown>[];
  links: Record<string, unknown>[];
  equations: Record<string, string>;
  parameters: Record<string, number>;
  delays: Record<string, number>;
  validationIssues: Record<string, unknown>[];
  recentChanges: Record<string, unknown>[];
  simulationRuns: SimulationRunSummary[];
};

// src/lib/simulation-runs.ts; normalised again by the route (src/lib/guide.ts) so only these fields reach the prompt.
type SimulationRunSummary = {
  runId: string;
  kind: "base" | "parameter" | "delay";
  changedVariable: string;   // label of the varied parameter/delay, or "Baseline"
  value: number;             // the tested value (0 for the base run)
  modelRevision: number;
  occurredAt: string;
  stock: string;             // the primary stock the metrics describe
  summaryMetrics: Record<string, number>; // initial, final, min, max, peakTime, minTime, netChange, overshoot, turningPoints, oscillating
  errors?: string[];
};

// Vensim-style run settings (src/lib/sim-model.ts). Integration uses timeStep; output is saved every savePer.
type SimulationSettings = { initialTime: number; finalTime: number; timeStep: number; savePer: number; timeUnit?: string };

// Structured simulation problem tied to model elements (MOD-06).
type SimulationIssue = {
  code: string; severity: "error" | "warning"; message: string;
  nodeIds: string[]; linkIds: string[]; variableId?: string; equation?: string; time?: number;
};
~~~

AI endpoints and provider keys must remain server-side.

Study conditions must be enforced through application logic rather than only hiding interface components.

## 14. Data collection

### 14.1 Direct evidence

- prior-knowledge pre-test score;
- individual no-AI post-test score;
- final model-quality score;
- sensitivity-analysis score;
- delay-analysis score;
- number and type of errors corrected;
- task-completion time;
- unseen transfer-task performance, if feasible.

### 14.2 Process evidence

- model operations and revisions;
- parameter changes;
- delay changes;
- simulation runs;
- help requests;
- external ChatGPT interaction records where available;
- integrated AI prompts and responses;
- highlighted model elements;
- revisions following AI assistance;
- independent corrections without AI assistance.

### 14.3 Indirect evidence

- perceived usefulness;
- perceived learning;
- confidence;
- cognitive load;
- trust in the guidance;
- perceived collaboration quality;
- short qualitative comments.

### 14.4 Analysis plan

Report descriptive statistics for each condition, including:

- mean;
- standard deviation;
- median;
- score distribution;
- effect size;
- confidence interval where appropriate.

With an adequate sample, compare the conditions using:

- one-way ANOVA when its assumptions are reasonable; or
- Kruskal-Wallis when the assumptions are not satisfied.

Conduct the following planned comparisons:

1. `external_ai` against `no_ai`;
2. `integrated_ai` against `no_ai`;
3. `integrated_ai` against `external_ai`.

If prior knowledge differs meaningfully between conditions, account for pre-test performance in the analysis.

If the sample is small, describe the project as a pilot study. Focus on feasibility, effect-size patterns, process traces and qualitative evidence instead of making strong population-level claims.

Team model outputs are team-level observations. Individual post-tests are individual-level observations. Multiple students who jointly create one model must not be counted as multiple independent model outcomes.

## 15. Participant flow

1. Participant reads the study information and provides consent where required.
2. Participant receives a pseudonymous participant and team ID.
3. Participant completes a prior-knowledge pre-test.
4. Facilitator delivers the same tool tutorial to every condition.
5. Team completes the collaborative modelling and debugging task.
6. Team completes the sensitivity-analysis task.
7. Team completes the delay-analysis task.
8. Each participant completes an individual post-test without AI.
9. Participant completes a short experience survey.
10. Facilitator exports the de-identified results.

### Suggested session duration

| Stage | Time |
| --- | ---: |
| Introduction and consent | 5 minutes |
| Pre-test | 5 minutes |
| Tool tutorial | 5 minutes |
| Collaborative modelling | 15 minutes |
| Sensitivity analysis | 10 minutes |
| Delay analysis | 10 minutes |
| Individual post-test | 10 minutes |
| Survey | 5 minutes |
| **Total** | **65 minutes** |

## 16. Success criteria

### 16.1 Product feasibility

- Every pilot team can enter and complete its assigned condition.
- Parameter and delay changes produce deterministic and visible differences.
- Comparison runs are correctly labelled.
- Integrated AI references only current model elements.
- AI references highlight the intended elements.
- Study events can be exported with the correct condition and task version.

### 16.2 Research feasibility

- The three conditions remain meaningfully distinct.
- Participants complete the study within the target time.
- The scoring rubrics can be applied consistently.
- The collected evidence supports all three planned comparisons.
- Student explanations reveal their reasoning rather than only their final answers.

Success means the pilot is runnable. It does not mean that any hypothesis has been confirmed.

## 17. Two-week delivery plan

### Days 1–2: Freeze the study

- Finalise the research question and hypotheses.
- Freeze the inventory task, equations and parameter ranges.
- Finalise the sensitivity and delay rubrics.
- Finalise the rules for external ChatGPT.
- Agree on the `ModelContext` and AI response contracts.

### Days 3–6: Parallel implementation

- Build parameter variation, delay controls and overlay graphs.
- Build AI context, step-by-step guidance prompting, response validation and highlighting.
- Prepare the research instruments, protocol and event schema.

### Day 7: Integration checkpoint

- Connect simulation state to the integrated AI.
- Verify all three study modes.
- Verify event logging from task entry to export.

### Days 8–9: Internal pilot

- Test with 3–6 non-study users where possible.
- Tune parameter ranges and delay values.
- Check task duration.
- Check whether AI gives away assessed answers.
- Check node and link highlighting.
- Freeze the prototype and task version.

### Days 10–11: Run pilot sessions

- Use a fixed facilitation script.
- Avoid providing different human assistance across conditions.
- Record technical failures and protocol deviations.

### Days 12–14: Analyse and deliver

- Score the models, sensitivity explanations, delay explanations and post-tests.
- Create condition-comparison tables.
- Select useful interaction traces.
- Write the findings, discussion and limitations.
- Finalise the report, presentation and demo backup.

## 18. Three-person ownership

| Owner | Main responsibility | Required outputs |
| --- | --- | --- |
| Person 1 | Modelling and simulation | Inventory model, sensitivity controls, delay logic and overlay graphs |
| Person 2 | Integrated AI | Structured context, step-by-step guidance prompting, mistake detection, response validation and highlighting |
| Person 3 | Research and evaluation | Instruments, protocol, recruitment, logging specification, scoring and analysis |

### Shared responsibilities

- All three members freeze the research design on Days 1–2.
- Persons 1 and 2 agree on the data contracts before coding.
- Person 3 checks that the collected events match the research measures.
- All three test every experimental condition.
- All three contribute to the discussion, limitations and presentation.

## 19. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Scope is too large for three people | Complete one model and all P0 requirements before starting P1 |
| External AI condition recreates integrated context | Disallow screenshots and project files during the first pilot and disclose the restriction |
| AI reveals assessed answers | Require an initial learner attempt and constrain the AI prompt |
| AI highlights the wrong element | Validate returned IDs against the current model revision |
| Sensitivity or delay differences are unclear | Pilot and freeze parameter ranges and initial values before the study |
| Prior knowledge differs across conditions | Use random assignment and a pre-test |
| Shared team outcomes are counted as independent results | Separate team-level model outcomes from individual post-tests |
| Sample is too small for significance claims | Frame the work as a pilot and emphasise effect sizes, traces and qualitative evidence |
| Facilitator behaves differently across conditions | Use one fixed script and record deviations |
| Research data exposes participants | Use pseudonymous IDs, minimal data collection and restricted access |

## 20. Open decisions

- Final inventory-model equations.
- Initial parameter values and assessed ranges.
- Participant count and team size.
- External ChatGPT model and version.
- Integrated AI model and version: decided as OpenAI `gpt-4o-mini` via the server-only provider layer (`OPENAI_MODEL` may pin a version), with Google Gemini `gemini-3.6-flash` (`GEMINI_API_KEY`, minimal thinking) as a keyed alternative and local Ollama `llama3.2:latest` as the no-key development fallback. The resolved provider and model are recorded per response.
- Whether external conversations can be collected consistently.
- Hosting and persistence approach.
- Whether the existing backend can be retained.
- Consent, data-retention and access requirements.
- Whether an unseen transfer problem fits within the session.

## 21. References

- Cheong, J. *A Pedagogical Design Study on Using Large Language Models to Support Systems Thinking and System Dynamics Learning*. UTC2704 final report.
- Cronin, M. A., Gonzalez, C., & Sterman, J. D. (2009). Why don't well-educated adults understand accumulation? *Organizational Behavior and Human Decision Processes, 108*(1), 116–130. https://doi.org/10.1016/j.obhdp.2008.03.003
- Ennion, M., & McLellan, R. (2025). Large Language Model Chatbots in education: Exploring literature insights on their impact and influence on learning behaviours. *Studies in Technology Enhanced Learning, 4*(1). https://doi.org/10.21428/8c225f6e.540b41b5
- Sterman, J. D. (1994). Learning in and about complex systems. *System Dynamics Review, 10*(2–3), 291–330. https://doi.org/10.1002/sdr.4260100214
- Sweeney, L. B., & Sterman, J. D. (2007). Thinking about systems: Student and teacher conceptions of natural and social systems. *System Dynamics Review, 23*(2–3), 285–311. https://doi.org/10.1002/sdr.366
- Existing Simfella implementation: https://github.com/leslieyip02/vensim
