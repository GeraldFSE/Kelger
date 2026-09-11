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

Study assignments are team-level: `sessionId`, `teamId`, `condition`, `taskVersion`, and `assignedAt`. An explicit project assignment is the default for that project; users without an explicit project assignment start in the `no_ai` control condition. A user override is available for facilitator testing, but must not silently split one team across conditions.

## What the product must expose

- An inventory model/task pack with a fixed version.
- Add, move, edit, delete, polarity, labels, equations, parameters, initial values, validation, and collaboration.
- Deterministic SFD simulation with parameter variation and delay values.
- At least three parameter values and at least three delay values with labelled overlays.
- Initial prediction and final explanation fields for both analyses.
- Integrated AI context containing the current revision, graph, equations, parameters, delays, validation issues, recent changes, task stage, learner prediction, and simulation summaries.
- Validated target IDs for AI focus, chosen from structured diagnostics rather than label matching. Every decision carries the finding it addresses (`focus`); a model-level finding such as "no inventory stock yet" yields guidance about what the diagram is missing, with no target and no invented element, and repeat requests escalate on that finding's code. The AI cannot edit the model or generate a complete model.
- Server-only task keys (`src/lib/task-keys/`) that detect likely task-specific mistakes for the assigned `taskVersion`; the key never reaches the browser.
- Research-event export after consent and de-identification have been implemented in the backend. Until then, guide turns are traced locally per project and exported by hand from the studio menu (`Export guide trace`), with no prompt bodies or identity fields.

## Integrated AI boundary

The deterministic local policy (`local-rules-v2`) selects one approved rung of step-by-step guidance: `next_step`, `targeted_hint`, or `explanation`. The configured provider only phrases that bounded action. The assistant gives one step per turn: `next_step` says which part of the model to look at and what to check; `targeted_hint` is offered only when the learner asks again about the same target and says what is wrong there and the kind of fix, never the exact equation or link. Escalation is computed from the bounded guide history the client returns, resets when the target changes, is withheld in simulation, sensitivity and delay stages until a prediction is written, and never applies to direct answer-key requests. General Systems Thinking questions ("what is a balancing loop?", "why do delays cause oscillation?", "give me an example of a CLD") receive an `explanation` with no highlights, answered with a generic example when one is asked for and still subject to the task-key leak check; anything that refers to the learner's own model or next move ("what should I do next?", "what's wrong with my model?", "I'm stuck") is a guidance request and goes to the ladder, and the step is asked to answer that question directly. The assistant never returns a complete model or an enumerated multi-step answer in one response.

Prompts are built in `src/lib/guidance-prompts.ts`: shared rules, one rung instruction, two or three exemplars for that rung (templated with the approved target's real label so an echoing model still names the right element), the approved targets with labels, and the allowed highlight IDs, followed by the bounded JSON context (graph, equations, parameters, delays, diagnostics, recent changes, simulation summaries, prior guide turns, task stage, prediction, question). The provider must answer with structured JSON. `src/lib/guidance-guard.ts` then rejects replies that are too long, use markdown, contain lists or step sequences, use answer-key phrasing, name an exact edit, write out an equation, reproduce a required task link or equation shape, or fail to mention the approved target (a placeholder label such as `New stock` also accepts its kind word). One stricter retry names the broken rule; a second rejection yields the neutral `AI_UNAVAILABLE` error and nothing else. The API returns `message`, `highlightNodeIds`, `highlightLinkIds`, `promptType`, the policy `decision`, and the resolved `source`/`model`. Highlight IDs are clipped server-side to the policy's allowed set (targets plus one-hop neighbours) and again client-side against the live model, so a reply can never point at an element that no longer exists (`AI-08`). The Guide panel shows the highlighted names as text and offers `Focus on canvas` and `Clear highlight`. Guidance is presented as a bounded thread (twelve turns) with each guide turn labelled by rung; `Need more help here?` re-requests on the same target so the policy can escalate, and the thread is cleared on a condition change. The Studio shows a neutral unavailable error when the provider cannot respond and does not substitute a hidden rule-based learner message.

Provider selection is server-side (`src/lib/ai-provider.ts`): `AI_PROVIDER=auto` uses OpenAI (`OPENAI_MODEL`, default `gpt-4o-mini`) when `OPENAI_API_KEY` is set and otherwise Ollama (`OLLAMA_MODEL`, default `llama3.2:latest`). Record the resolved provider and model with every study trace so the pilot can report which model produced each message. Provider keys and privileged clients must never enter browser code.

## Facilitator workflow

The local `/admin` console is a development seam. It lets a facilitator:

1. choose the default condition;
2. assign a condition to a project;
3. optionally apply a user override for routing tests;
4. inspect users, projects, and local readiness summaries.

The current prototype stores this in browser `localStorage` and therefore only knows about accounts on the same browser. Before participant use, move the user directory, assignments, consent, and research events to authenticated InsForge tables with facilitator-only writes, RLS, revisions, and an audit trail.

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
