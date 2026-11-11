# Collaboration transport

Studio collaboration is operation-based. Each client can add, move, update, or delete a node or arrow; the operation carries a unique ID, project ID, base revision, schema version, normalized operation type, revision, sender ID, and timestamp. Receivers ignore operation IDs they have already applied, so reconnects and duplicate realtime deliveries do not duplicate graph elements. The hook also keeps a bounded `recentChanges` list (last ten accepted operations as payload-free summaries: operation type, revision, element IDs, own or collaborator) that the integrated guide receives as context. The same operation shape is ready to be written to the normalized persistence contract in `docs/persistence.md`.

## Current behavior

Causal arrows can carry flow edge IDs in either endpoint. Snapshot normalization
indexes physical flows before resolving arrows, independent of row order.
Patches retain those IDs; local deletion and remote application remove arrows
entering or leaving deleted flows, including flows removed with a node. Reconnect
loads the authoritative snapshot with the same endpoint rules. No operation or
file schema version changes. Upgrade all clients before collaborative editing
of flow-sourced arrows; older clients discard those arrows during snapshot loading.
See [rollout precautions](flow-import-migration.md).

```mermaid
flowchart LR
    Edit[Add, move, rename, or link] --> Local[Apply locally]
    Local --> Buffer[Cloud save buffer]
    Buffer --> RPC[studio_apply_operation]
    RPC --> Notify[project_changed on studio:* channel]
    Notify --> Remote[Other devices reload the saved model]
    Local --> Draft[Recovery draft in localStorage]
    Local --> Presence[Presence and cursors: realtime + BroadcastChannel]
    Peer --> Merge[Idempotent operation merge]
    Remote --> Merge
    Merge --> Canvas[All clients render the same graph]
```

Every project is an InsForge cloud project and every participant signs in with an InsForge account; the browser-local account (and with it the no-backend mode) was removed on 2026-10-12. Old `morrow:*` account keys may remain in a browser's `localStorage` but are no longer read. The same-origin `BroadcastChannel` still carries presence between tabs, and the latest snapshot is still cached in `localStorage` under the project ID as a recovery copy. Cross-device participants open the shared project link directly.

Display name, Fluent avatar, and cursor color are profile properties. They are loaded into the presence payload when a project opens and can only be changed from `/account` (`/profile` redirects there); the editor avatar stack is informational and has no edit action. The current collaborator is labelled `(you)` in the hover name tag. The stack shows one avatar per account: InsForge's initial roster identifies members by account ID while Kelger's profile broadcast uses a per-tab ID carrying `accountId`, so `src/lib/presence-identity.ts` merges them and keeps the richer profile entry, and never shows the signed-in account twice.

Collaboration is a product capability held constant across the three conditions. The revised study assigns a whole pilot team to one project condition; the shared model is a team-level observation, while individual post-tests remain individual-level evidence.

## InsForge setup boundary

For cross-device collaboration, configure the InsForge project with a realtime channel pattern matching `studio:*`. The app publishes these event names:

- `project_changed` — sent by the database after an accepted operation; clients reload the authoritative model rather than trusting a peer's graph.
- `presence_profile` — a participant's display name, avatar and colour.
- `cursor_move` — an ephemeral canvas position rendered as a colored pointer with the collaborator name.
- `presence:join` and `presence:leave` — ephemeral participant state emitted by InsForge realtime. Same-origin tabs use the local presence request/join/leave messages handled by the browser channel.

The client uses the public anon key and authenticated browser session. Graph changes always go through the database; if the realtime channel is unavailable the Studio shows the offline state and other devices catch up when they reload or reconnect. Same-origin tabs still exchange presence and cursors over `BroadcastChannel`, but never graph operations (removed with local mode on 2026-10-12). Durable cross-device history should be added through an InsForge database table and RLS policy in a separate backend migration; the current adapter deliberately does not pretend that a realtime-only channel is durable storage.
