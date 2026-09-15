# UX study transition

The current PRD supersedes the AI-access/learning-outcomes comparison. All current sessions resolve to the same assistant eligibility, using the legacy `integrated_ai` wire value. Cloud and local historical assignments no longer decide access. Project permissions, admin identity and global assistance pause remain enforced. The release switch remains off, preserving the user's temporary hide request.

## Admin changes

The mounted `ResearchConsole` lists cross-account projects, retains task-version editing and consent status, removes group assignment and assessed-score entry, and shows a pooled activity overview. Realtime invalidation and bounded pagination remain in use. The assistant control explicitly reports the release hide and cannot override it.

No database migration is required for this compatibility-first change. Existing condition columns/defaults, assessment records, operation history and legacy RPCs remain untouched. The stored condition on a newly created project is legacy metadata, not current entitlement. The old `studio_compare_groups` aggregate endpoint is read through a pooling adapter: only additive operational counts are shown. Distinct owners are not summed across old groups, and score means are not repurposed. Other legacy admin components are unmounted reference code, not the current console.

## Measurement boundary

The current page does not collect UX survey responses, per-round completion or participant-level timing. Those require the approved proposal and a versioned participant/session schema. Existing learning scores remain historical and are excluded from the new page. Operational totals include historical events; they must not be reported as current-round UX evidence. New task versions can separate future pilot activity without editing frozen inventory equations or historical records.

## Test path

- `study-environments.test.ts`: users and projects with old assignments all resolve to shared assistant eligibility.
- `ux-analytics.test.ts`: pools additive counts and excludes learning metrics and group-level distinct owners.
- `/api/intervention/route.test.ts`: the temporary release hide still blocks requests before provider execution.
- Run typecheck, lint, tests and production build.
- Admin smoke check: no group buttons/learning-score forms; all-project list, task editing and live status retained; one totals column; missing UX measures labelled; release pause explanation visible.
- Non-admin routes remain server protected; the assistant remains absent on the canvas. On a future authorised release, test old `no_ai` and `external_ai` projects with an owner/editor and confirm assistant availability; reject unrelated users and respect global pause.
