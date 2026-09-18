# Model patch save fix

The deployed studio_apply_operation function applied subtraction before JSON
extraction, causing the unknown-minus-unknown error. This migration parenthesizes
both nodePatch and edgePatch extraction. Permissions, revision checks, idempotency,
history and other operations are unchanged. No project data is changed.

The CLI-generated migration is ordered after the live head and before the
unrelated pending deletion migration so only this fix is deployed.

Run node scripts/test-model-patches.mjs before and after migration. It compiles
the deployed update statements against a nonexistent project (no rows changed),
then evaluates their exact expressions against synthetic JSON. This is live SQL
verification, not an authenticated browser end-to-end test.

Recovery: export the local draft first. After the fix, reload the server version,
import that export, and wait for Saved. Keep the export until verified.
