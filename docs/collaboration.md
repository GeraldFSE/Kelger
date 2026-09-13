# Collaboration transport

Studio collaboration is operation-based. Each client can add, move, update, or delete a node or arrow; the operation carries a unique ID, project ID, base revision, schema version, normalized operation type, revision, sender ID, and timestamp. Receivers ignore operation IDs they have already applied, so reconnects and duplicate realtime deliveries do not duplicate graph elements. The hook also keeps a bounded `recentChanges` list (last ten accepted operations as payload-free summaries: operation type, revision, element IDs, own or collaborator) that the integrated guide receives as context. The same operation shape is ready to be written to the normalized persistence contract in `docs/persistence.md`.

## Current behavior

```mermaid
flowchart LR
    Edit[Add, move, rename, or link] --> Local[Apply locally]
    Local --> Save[Save project snapshot]
    Local --> Browser[BroadcastChannel]
    Local --> Realtime{InsForge configured?}
    Browser --> Peer[Other same-origin Studio tabs]
    Realtime -->|yes| Cloud[studio:* realtime channel]
    Realtime -->|no| LocalOnly[Local tab sync remains active]
    Cloud --> Remote[Other connected devices]
    Peer --> Merge[Idempotent operation merge]
    Remote --> Merge
    Merge --> Canvas[All clients render the same graph]
```

The local transport makes the feature testable without backend credentials, but the product UI still requires a signed-in identity. Without InsForge, the sign-in screen creates a lightweight email/password local account, stores only a browser-side password hash in `localStorage`, and keeps the account available after logout; this is only a prototype access gate, not production authentication. It works across tabs on the same origin and keeps the latest snapshot in `localStorage` under the project ID. A new tab asks its peers for the latest snapshot before it begins editing. Cross-device participants open the shared project link directly.

Display name, Fluent avatar, and cursor color are profile properties. They are loaded into the presence payload when a project opens and can only be changed from `/profile`; the editor avatar stack is informational and has no edit action. The current collaborator is labelled `(you)` in the hover name tag.

Collaboration is a product capability held constant across the three conditions. The revised study assigns a whole pilot team to one project condition; the shared model is a team-level observation, while individual post-tests remain individual-level evidence.

## InsForge setup boundary

For cross-device collaboration, configure the InsForge project with a realtime channel pattern matching `studio:*`. The app publishes these event names:

- `operation` — a graph operation to add, move, update, or delete a node or arrow.
- `snapshot` — a current project snapshot sent in response to a state request.
- `import_snapshot` — a validated JSON model replacement, including its title, nodes, and edges.
- `cursor_move` — an ephemeral canvas position rendered as a colored pointer with the collaborator name.
- `presence:join` and `presence:leave` — ephemeral participant state emitted by InsForge realtime. Same-origin tabs use the local presence request/join/leave messages handled by the browser channel.

The client uses the public anon key and authenticated browser session, then gracefully falls back to same-origin sync if the channel is not configured or unavailable. Durable cross-device history should be added through an InsForge database table and RLS policy in a separate backend migration; the current adapter deliberately does not pretend that a realtime-only channel is durable storage.
