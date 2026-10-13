# Project deletion

Deployment: applied to the linked Kelger backend (then labeled Nodal) on
2026-09-18 after confirming the missing function caused the dashboard's
schema-cache error. No existing user project was deleted during deployment or
verification.

Apply `20260918091459_delete-project.sql` before releasing the cloud-card delete option. The additive RPC checks `auth.uid()` and the project owner in the DELETE statement; admin read access and shared edit access do not grant deletion. No direct table deletion grant or existing RLS policy changes are introduced.

Existing foreign keys cascade cloud nodes, edges, snapshots, operations and research records. Local chats and exported files remain separate. The dialog names the target and warns that deletion cannot be undone; Cancel receives initial focus. Failed deletes leave the card in place. Successful deletion refreshes pagination and broadcasts project/admin invalidation.

Test: owner confirms deletion of a disposable project; cancel leaves it untouched; non-owner and anonymous RPC calls fail; refresh confirms the project is absent; deleting the last item on a later page returns to the previous page. Do not delete existing user projects for testing.
