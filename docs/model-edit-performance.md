# Model editing performance

Implemented improvements:

- Node/edge callbacks use the current snapshot rather than captured render arrays, preserving consecutive same-turn edits and keeping callback identities stable across model changes.
- Group move/format preparation uses an ID map: O(nodes + moved nodes), instead of repeated full-array searches. Duplicate positions collapse to the final valid position; unchanged and invalid moves are omitted.
- Update payloads include only changed fields, including explicit optional-field clears.
- React Flow group drag batches copy the position map once per event batch instead of once per moved node. Pointer previews remain local; the final group position is saved on drag completion.
- Cloud refreshes are single-flight, coalescing overlapping invalidations. They wait for pending saves, then read only the authorised project's revision. Full graphs are loaded only when a newer revision is available. Failed reads remain visible errors.
- Existing batched group deletion, cascading edge deletion, operation IDs, serial writes and debounced local recovery snapshots remain intact. No infrastructure or permission changes were needed.

Verification: `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`.
The domain regression includes 10,000 selected nodes (algorithm test, not a browser-capacity claim). The revision test checks the exact bounded, single-column query.

Manual browser checks:
1. Add, rename and delete nodes quickly; confirm no earlier edit disappears.
2. Drag a selection; verify the network sends one move operation on release, not one per pointer movement. Selecting/deselecting is not a database write.
3. Submit an unchanged field: no operation should be sent. Editing one field should send only that changed field.
4. After an own-save notification, expect a revision probe rather than a full `studio_load_project` request. Edit in another authorised tab: the other tab should fetch and display the newer model.
5. Slow the network and edit while a remote refresh is active; local pending edits must not be replaced. Disconnect and confirm an explicit save/sync error rather than silent success.

Remaining scale limits: a genuinely newer remote revision still loads the complete bounded model; undo/import still replace a graph; revisions serialize writes per project; local recovery snapshots serialize the graph; rendered capacity needs browser frame-time testing. Operation-delta replay, incremental checkpoints and multi-client load testing are further work, not claimed by this change. No measured cost reduction or concurrency capacity is asserted.
