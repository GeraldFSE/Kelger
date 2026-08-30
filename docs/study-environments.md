# Study environments

## What is different about this software?

Nodal is not only a diagram editor and not only a chatbot. It combines three things in one study surface:

1. A shared causal-loop and stock-and-flow canvas where two learners can build the same model together.
2. A deterministic SFD simulation that makes the consequences of the model inspectable while the learners are still working.
3. A graph-aware support layer whose timing and strength can be controlled as an experimental condition.

That combination lets the team compare support around the learner's actual model state. A generic tutor can answer a question, but it does not know whether the learner has connected a flow to the correct stock, introduced a feedback loop, or produced a simulation that behaves inconsistently with the diagram.

The intended contribution is therefore not a claim that AI is better. It is a controlled way to study whether model-grounded, appropriately timed support helps learners reason about systems while preserving learner agency.

## What we want to test

The primary research question is:

> When learners complete the same Systems Thinking modelling task, does graph-aware support improve model quality and recovery from difficulty compared with a conventional editor, and does the timing of support affect learner agency and reliance?

Useful secondary questions are:

- Does reactive help, requested explicitly by a learner, help them recover without taking over their reasoning?
- Does autonomous support identify moments where intervention is warranted, while choosing `observe` during productive struggle?
- Do learners create more complete causal structures and more coherent SFD behaviour when support is grounded in the active graph?
- In a separate follow-up study, what changes in the interaction process—not just the final model—when learners collaborate with a peer?

These are hypotheses and evaluation questions, not product outcomes. The approved study protocol should define the task, sample, consent, measures, and analysis before any research claim is made.

## Study conditions

All three conditions should use the same editor, task, time allowance, diagnostics, and instructions unless a versioned study configuration explicitly says otherwise.

The proposal's main three-condition evaluation is individual-use. The collaborative canvas remains important as the product foundation and may be evaluated in a separate collaboration study, but it should not vary between the first condition groups unless collaboration is intentionally added as a second factor.

| Condition | Learner experience | What it isolates |
| --- | --- | --- |
| Conventional | Editor, validation, and simulation. No graph-aware AI guidance. | Baseline modelling performance and natural recovery. |
| Reactive | Graph-aware help appears only after an explicit request. | The effect of grounded help when the learner controls timing. |
| Autonomous | A policy evaluates relevant modelling events and possible impasse. It may choose `observe` and remain silent. | Whether context-aware timing improves support without unnecessary interruption. |

The policy should choose one level from the intervention ladder—`observe`, `metacognitive_prompt`, `socratic_question`, `targeted_hint`, `explanation`, or `direct_correction`. The language model may phrase the selected action, but it must not silently modify the model or escalate the support level. Suggested graph changes remain previews until the learner accepts them.

In the current local prototype, a small deterministic policy (`local-rules-v1`) chooses the level and Ollama provides the wording. The default model is `llama3.2:latest`, a small model already available locally that is still practical on constrained hardware. If Ollama is unavailable or produces output outside the approved shape, the request falls back to a rule-based message and reports that fallback to the learner. This enables a usable pilot seam without pretending that a free-form LLM is the intervention policy.

## Admin workflow

The `/admin` page is a local prototype of the facilitator console. An administrator can:

- choose the default condition for new projects;
- see signed-in users known to the current browser, including their name, email, avatar, and last-seen time;
- assign a condition and pseudonymous participant code to an individual user;
- assign a condition to an individual project;
- give the project a pseudonymous participant code; and
- see the effective assigned condition reflected in the Studio header.

User assignments take precedence over project assignments, which take precedence over the default condition. This makes participant routing explicit while preserving a useful project fallback for local testing.

The current console stores configuration in browser `localStorage` so the team can test the workflow without an InsForge project. The user list is therefore limited to accounts that have signed in on that browser; it is not a cross-device directory or an authentication boundary. Before live participant use, move users and assignments to InsForge with facilitator authentication, project- and user-scoped RLS, an append-only configuration revision, and an audit trail. Do not place an admin key in the browser.

```mermaid
flowchart LR
    Admin[Facilitator / researcher] --> Console[Admin console<br/>/admin]
    Console --> Config[Versioned study configuration]
    Config --> UserAssignment[User assignment<br/>participant code + condition]
    Config --> ProjectAssignment[Project fallback<br/>participant code + condition]
    UserAssignment --> Routing{User assignment exists?}
    ProjectAssignment --> Routing
    Routing --> Session[Individual Studio project]
    Session --> Experience[Same task + editor<br/>condition-specific support]
    Experience --> Trace[Consented de-identified trace]
```

The condition indicator is intentionally visible in the Studio so a facilitator can verify routing and participants are not unknowingly moved between conditions. Reactive requests and autonomous checks are now functional through the local policy/Ollama seam. The indicator alone does not implement the intervention policy; the final offline-trained classifier and consented trace are still research-workflow work.
