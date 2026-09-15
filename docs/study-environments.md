# Study conditions and facilitator routing

## Product difference

Nodal combines one collaborative CLD/SFD canvas, deterministic simulation, validation, and a controlled AI-access comparison. The study has one pilot team structure; it is not an integration of separate research groups or product tracks.

A generic chatbot can answer a question, but it cannot see whether a learner connected a flow to the correct stock, introduced a feedback link, or produced behaviour that conflicts with the diagram. The integrated condition makes that model state available to the assistant while keeping the learner responsible for the model.

## Research question

> Does integrating model-aware AI into a collaborative Systems Thinking modelling tool improve model quality, sensitivity and delay reasoning, error correction, transfer, and learner experience compared with no AI or external ChatGPT access?

The comparison is exploratory and feasibility-focused. The repository must not present these outcomes as findings.

## Conditions

All conditions use the same inventory task, project editor, collaborators, diagnostics, simulation, sensitivity controls, delay controls, tutorial, instructions, and time allowance.

| ID | Learner experience | Role in the study |
| --- | --- | --- |
| `no_ai` | Collaborative Simfella without AI support. | The only control condition. |
| `external_ai` | Simfella plus ordinary ChatGPT in a separate window. In the first pilot, learners do not provide model files or screenshots to ChatGPT. | Tests generic external AI access. |
| `integrated_ai` | Simfella's server-side guide route receives bounded model context and can return concise guidance plus node/link targets for visual highlighting. Phrasing uses OpenAI, with Ollama as the local no-key fallback. | Tests model-aware integration against both baselines. |

Study assignments are project-level: `sessionId`, `teamId`, `condition`, `taskVersion`, and `assignedAt`. Users always start in the `no_ai` control condition. An externally provisioned project assignment overrides that baseline for every user in the project; there is no user-level override path, so one project cannot silently split its participants across conditions.

## What the product must expose

- An inventory model/task pack with a fixed version.
- Add, move, edit, delete, polarity, labels, equations, parameters, initial values, validation, and collaboration.
- Deterministic SFD simulation with parameter variation and delay values.
- At least three parameter values and at least three delay values with labelled overlays.
- Initial prediction and final explanation fields for both analyses.
- Integrated AI context containing the current revision, graph, equations, parameters, delays, validation issues, recent changes, task stage, learner prediction, and simulation summaries.
- Validated highlight IDs for AI focus: the model picks them from the submitted graph and the server discards any that do not exist. The AI cannot edit the model or generate a complete model.
- Server-only task keys (`src/lib/task-keys/`) that detect likely task-specific mistakes for the assigned `taskVersion`; the key never reaches the browser. The diagram mode is inferred from the graph: with no stocks, flows, or clouds the model is a CLD and the checks ask for the key variables, signed arrows, a closed loop, a balancing loop, and the delay, ending in an `info` tip that the learner can now turn inventory into a stock; otherwise the stock-and-flow checks apply.
- Research-event export after consent and de-identification have been implemented in the backend. Until then, guide turns are traced locally per project and exported by hand from the studio menu (`Export guide trace`), with no prompt bodies or identity fields.

## Integrated AI boundary

The MVP guide is a single-prompt chat flow. The browser sends the learner's question (or none for `Next step` / a simulation run), the newest six chat turns, and the live model; the server recomputes structured diagnostics (generic plus the server-only task key for the assigned `taskVersion`) and builds `[system, ...history, user]`, where the user message carries the question, the inferred diagram mode (CLD or SFD) with a one-line brief for that level, the two most important current findings ranked task-key first (or a statement that nothing is wrong plus any tip to relay) with an instruction to paraphrase rather than recite them, the guide's own previous reply quoted so a follow-up says something new, a request to compare the latest run with the learner's prediction when both exist, and a bounded JSON view of nodes (with the learner's short note on each), links, equations, a one-line shape summary, diagnostics, prediction, and recent simulation runs (`src/lib/guide-prompt.ts`). The fixed system prompt (`mvp-chat-v3`) answers concept questions before applying the step rule, asks for one useful step at a time naming elements by their exact label and ending with a question where natural, forbids the complete model, the exact equation, or a list of steps, and asks for the reply in one of two shapes chosen by provider (`src/lib/guide-phrase.ts`): providers with function calling (Gemini today) get a `highlight_elements` tool — the model calls it once with node/link ids and a short reason and writes its message as plain text in the same turn; if it only calls the tool, the server answers the call once and asks for the text, never more — while OpenAI and Ollama return JSON with `message`, `highlightNodeIds`, `highlightLinkIds`. Either way ids are validated against the submitted model, the canvas draws a monochrome halo (soft ink glow, fade-in, reduced-motion safe) around them, and the panel shows the names plus the tool's reason. `pnpm eval` measures these behaviours, including whether the tool was used (`evals/README.md`).

There is no deterministic policy ladder, rung, or escalation in the MVP: the model decides what to say within those rules. `src/lib/guide-leak.ts` then rejects a written-out equation, a numbered step list, or the task key's required links and equation shapes, returning the neutral `AI_UNAVAILABLE` error with no retry and no substitute text. Highlight IDs are filtered against the submitted model on the server and against the live model in the browser, so a reply can never point at an element that no longer exists (`AI-08`). The Guide panel shows the highlighted names as text and offers `Focus on canvas` and `Clear highlight`; the thread is bounded to twelve turns and cleared on a condition change. Direct answer-key requests are flagged in the trace for analysis rather than routed differently.

Provider selection is server-side (`src/lib/ai-provider.ts`): `AI_PROVIDER=auto` uses OpenAI (`OPENAI_MODEL`, default `gpt-4o-mini`) when `OPENAI_API_KEY` is set, else Gemini (`GEMINI_MODEL`, default `gemini-3.6-flash`, with `GEMINI_THINKING_LEVEL=minimal`) when `GEMINI_API_KEY` is set, and otherwise Ollama (`OLLAMA_MODEL`, default `llama3.2:latest`). Record the resolved provider and model with every study trace so the pilot can report which model produced each message. Provider keys and privileged clients must never enter browser code.

## Facilitator workflow

The local `/admin` console is a development seam. It lets a facilitator:

1. inspect the No AI participant baseline;
2. provision a condition for a project;
3. inspect projects and local readiness summaries.

The current prototype stores this in browser `localStorage` and therefore only knows about projects on the same browser. Before participant use, move project provisioning, consent, and research events to authenticated InsForge tables with facilitator-only writes, RLS, revisions, and an audit trail.

```mermaid
flowchart LR
  Facilitator --> Admin[/admin]
  Admin --> Assignment[Team/project assignment]
  Assignment --> Condition{no_ai / external_ai / integrated_ai}
  Condition --> Task[Same task + same tool]
  Task --> Evidence[Model, analysis, process and experience evidence]
  Evidence --> Export[De-identified export]
```

## Measures and unit of analysis

Direct evidence includes pre-test, individual no-AI post-test, model quality, sensitivity, delay, errors, and completion time. Process evidence includes revisions, parameter/delay changes, simulations, help requests, AI targets, highlights, and follow-on edits. Indirect evidence includes usefulness, perceived learning, confidence, cognitive load, trust, collaboration quality, and short comments.

Team-created models are team-level observations. Individual post-tests are individual-level observations. Do not count multiple collaborators on one model as multiple independent model outcomes.

## Scope boundary

This pilot is not full Vensim parity, arbitrary Vensim import, complete-model generation, autonomous timing as an independent variable, custom model training, production analytics, or a claim that integrated AI improves learning. Those are explicitly outside the revised PRD unless separately approved.
