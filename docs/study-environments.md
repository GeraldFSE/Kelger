# Study conditions (retired)

This note records the original three-condition study design so legacy data stays interpretable. It is superseded by `PRD.md` and does not describe current product or study behaviour.

## What it was

The first proposal compared three conditions on the same inventory task and the same collaborative canvas:

| ID | Learner experience |
| --- | --- |
| `no_ai` | Kelger (then Simfella) without AI support; the control. |
| `external_ai` | Kelger plus ordinary ChatGPT in a separate window. |
| `integrated_ai` | Kelger with a server-side, model-aware AI guide. |

Assignments were project-level (`sessionId`, `teamId`, `condition`, `taskVersion`, `assignedAt`) and stored in browser `localStorage` under `utc2704:study-config`.

## What remains

- The revised PRD replaced the comparison with a single UX pilot: no study groups, no learning-gain tests, no external-AI comparison.
- The integrated AI guide was hidden behind a release switch and then removed from the code in November 2026 (chat panel, `/api/intervention`, providers, leak check, canvas halos, admin global pause). Every participant uses the same modelling tool.
- `src/lib/study-environments.ts` still reads an older project's stored assignment (`getStudyAssignment`) so its task version survives in exports. The condition values are legacy metadata only.
- Database columns that hold a condition, historical `guide_request` research events, and the `studio_assistance_*` tables are kept for compatibility. The assistance RPCs and realtime channel were switched off by [`migrations/20261113123818_retire-ai-assistance.sql`](../migrations/20261113123818_retire-ai-assistance.sql). See [Architecture](./architecture.md#model-feedback).

## Unit of analysis

Team-created models are team-level observations. Do not count multiple collaborators on one model as multiple independent model outcomes.
