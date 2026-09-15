# Multi-device canvas sync

Cloud projects use authenticated InsForge operations and a project-scoped
`studio:<projectId>` realtime channel. Both devices must sign in and open the
same project URL. Different users need a shared project; private projects remain
owner-only (administrators may inspect but cannot edit another owner's private model).

The database remains authoritative. Realtime messages invalidate the local
cache; they cannot inject a model into another browser. Reconnecting rechecks
the saved revision, refreshes presence, and fetches a newer model if needed.
Canvas cleanup does not disconnect the shared SDK socket used by other panels.

Concurrent incremental edits now use a separate acknowledged server revision.
A server-confirmed revision conflict receives up to three retries with bounded
backoff and the same operation ID. Each retry sends the original small patch,
not a replacement graph. Different-field edits are retained; the last accepted
write wins for the same field; an update cannot resurrect a deleted node.
After rebasing, the queue drains before fetching the authoritative graph, even
if its revision equals the optimistic local revision.

Whole-model imports and undo/redo replacements are not rebased after conflicts:
they stop rather than silently overwrite remote work. Network/permission errors
and exhausted retries remain visible; the draft can be exported. This is not an
offline-editing/CRDT implementation and unsaved edits must not be assumed durable
across a closed tab.

## Verification

- Live backend inspected: `studio:%` enabled, project-scoped subscribe/publish
  policies installed, `project_notify` trigger enabled. No backend migration needed.
- Unit tests cover two simulated writers, preservation of operation IDs,
  acknowledged revisions for queued writes, bounded retries, and replacement
  conflicts. These are not a two-physical-device test.

## Two-device acceptance check

1. Sign into both devices, open the same shared project's URL.
2. Add a node on A, rename it on B, move a selection on A, delete a node on B.
   Confirm both canvases converge, including removal of attached edges.
3. Add different nodes simultaneously. Both should remain after saving; neither
   device should permanently fail on the first revision conflict.
4. Edit different fields concurrently, then the same field: confirm both fields
   survive in the first case and both devices agree in the second.
5. Disconnect B without editing, change A, then reconnect B. Confirm B catches up
   and connection/presence displays recover.
6. Leave one canvas while another panel uses realtime. That panel should stay
   connected. Verify a non-owner cannot access a private project.

Physical-device acceptance requires signed-in sessions and remains unverified
by the automated checks in this change.
