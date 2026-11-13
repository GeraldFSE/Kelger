# UX study transition

The current PRD supersedes the AI-access/learning-outcomes comparison. There are no study groups and, since November 2026, no AI guide: every participant uses the same modelling tool. Cloud and local historical assignments are legacy metadata and decide nothing. Project permissions and admin identity remain enforced.

## Admin changes

The mounted `ResearchConsole` lists cross-account projects, retains task-version editing and consent status, removes group assignment and assessed-score entry, and shows a pooled activity overview. Realtime invalidation and bounded pagination remain in use. The old AI assistance control (global pause) was removed with the guide.

No destructive database migration was applied for this change. Existing condition columns/defaults, assessment records, operation history, historical `guide_request` events, the `studio_assistance_*` tables and legacy RPCs remain untouched. The reversible migration [`migrations/20261113123818_retire-ai-assistance.sql`](../migrations/20261113123818_retire-ai-assistance.sql) (applied 2026-11-13) revoked the assistance RPCs from signed-in users and disabled the `kelger:assistance` realtime channel without deleting rows. The stored condition on a newly created project is legacy metadata, not current entitlement. The old `studio_compare_groups` aggregate endpoint is read through a pooling adapter: only additive operational counts are shown. Distinct owners are not summed across old groups, and score means are not repurposed. Other legacy admin components are unmounted reference code, not the current console.

## Measurement boundary

The current page does not collect UX survey responses, per-round completion or participant-level timing. Those require the approved proposal and a versioned participant/session schema. Existing learning scores remain historical and are excluded from the new page. Operational totals include historical events; they must not be reported as current-round UX evidence. New task versions can separate future pilot activity without editing frozen inventory equations or historical records.

## Test path

- `study-environments.test.ts`: older stored assignments still parse for their task version; invalid ones are ignored.
- `ux-analytics.test.ts`: pools additive counts and excludes learning metrics and group-level distinct owners.
- Run typecheck, lint, tests and production build.
- Admin smoke check: no group buttons/learning-score forms; all-project list, task editing and live status retained; one totals column; missing UX measures labelled.
- Non-admin routes remain server protected; the Studio shows no assistant button, chat panel or halo.
