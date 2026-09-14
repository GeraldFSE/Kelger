# Global assistance access

Admin → **AI assistance access** → **Pause assistance** / **Resume assistance**.
The default is enabled. Only the verified allowlisted administrator, as checked
by `studio_is_admin()`, can change it. Pausing stops new provider calls for all
integrated-AI projects, including an admin's own projects. It does not alter
study assignments, diagnostics, models, simulation, or local chat history.
External ChatGPT is outside this app and cannot be disabled by this control.

Migration `20260914174853_assistance-control.sql` adds a singleton settings row,
append-only admin-readable audit records, authenticated availability projection,
admin-only setter, and a server-published realtime channel. It does not modify
existing model/user tables or their access rules. The initial row is operational
configuration, not participant data. Apply with the normal migration workflow.

The intervention route checks status afresh immediately before provider dispatch.
Unknown/missing status or a database failure blocks dispatch (fail closed), with
no alternate-provider bypass. The switch is not an automatic quota detector.
Requests which have passed this check or reached the provider may still complete;
pausing does not cancel or refund those requests. Open panels receive realtime
invalidations and refetch, and recheck on reconnect/visibility changes. Even if a
panel misses an event, the server still blocks its next request. Pausing is a
reversible operational action; every actual transition records actor and time.

## Test path

1. Apply the migration; inspect grants/RLS and confirm the singleton starts enabled.
2. `pnpm test` verifies paused, malformed/missing-status and backend-error cases
   cause zero provider calls, and resuming permits the normal request path.
3. In a verified admin account, pause from `/admin`. In another signed-in tab on
   an integrated-AI project, confirm the notice and disabled composer. History
   and Simulate must remain usable. Direct assistant POSTs must return 503 with
   `ASSISTANCE_PAUSED`, without a provider call.
4. Resume; open panels should re-enable. Reload to check persistence. Inspect
   `studio_assistance_audit` as admin to verify transition timestamps.
5. A non-admin's `studio_set_assistance` call must be denied; direct table writes
   must be denied for both ordinary authenticated clients and the app admin.
6. Disconnect the backend: availability failures must not call an AI provider.

Signed-in UI and cross-account checks require verified app accounts; no test
users or participant outcomes are seeded by this migration.
