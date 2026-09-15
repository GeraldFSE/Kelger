# Local assistant history

Assistant conversations are stored asynchronously in the browser's IndexedDB
database `utc2704-assistant` (database version 1), in `conversations`. Records
retain payload version 2 and the existing project/session key and study condition.
Version-1 payloads remain readable; the next save upgrades the payload.
This is local-device storage, not cloud sync or a research-event database.

On the first read of a project without an IndexedDB record, validated legacy
`utc2704:assistant-history:*` localStorage data is imported atomically. The old
copy remains as a recovery backup; subsequent reads prefer IndexedDB, including
an explicitly empty conversation. New saves never write to localStorage.

The live view displays twelve messages; **History** exposes the entire saved
transcript with search, timestamps, and 50-message pagination. Full transcript
retention is separate from bounded working context. Records remain project-scoped, not account-scoped;
browser storage is not an access-control boundary on shared devices.

Reads and writes are ordered within the tab and resolve after transactions
complete. The studio waits for hydration before accepting assistant requests,
ignores loads from a departed project/condition, and reports load/save failures.
A failed load does not write an empty conversation over existing data. Modelling
remains available. Saves merge transcript message IDs transactionally, so a stale
tab cannot erase another tab's archived messages. Active context remains
last-writer-wins; reload to see another tab's messages.

## Working context and compaction

The composer ring estimates the next request's context, including prompt text,
bounded model JSON, active conversation, draft question, excerpt memory and a
512-token reply reserve. Server-only task diagnostics may change the final
estimate slightly. UTF-8 bytes divided by three is an approximate token heuristic,
not billing usage or an exact provider-tokenizer count.

The application working budget is **16,000 estimated tokens**. On send, the server
compacts at **80% (12,800)**, retaining the newest six messages verbatim within the
existing 1,200-character transport limit. A 128-message safeguard also triggers
compaction. The budget leaves headroom for model changes and replies; it is not
the provider's native context limit. Ollama receives `num_ctx` explicitly using
the [documented API setting](https://docs.ollama.com/faq). Provider configurations
with smaller limits may still reject the request and use normal error handling.

Compaction makes deterministic, labelled excerpts of older messages (first/last
passages, at most 3,600 characters total). It makes no extra model call and adds
no generated facts. It is lossy: older details are omitted as memory fills. A
compaction is adopted only if it reduces context size. Full original messages
remain in History; compaction never deletes them or modifies the model. Historical
excerpts are untrusted user-message data, never system instructions. Current model
JSON remains authoritative and the existing task-key leak check stays enabled.

The server recomputes context before each provider call. If model and recent
messages still exceed the budget, it returns 413 without calling a provider.
The UI explains the issue and preserves history. On a successful reply, compacted
context is saved with the new messages. A failed provider call does not overwrite
working context. No-AI and external-AI projects still cannot use the guide.

Legacy messages already discarded by the old twelve-message cap cannot be
recovered. Full retention applies going forward, on this device; clearing browser
storage removes the transcript. No chat data is uploaded to the study database.

Verification: `pnpm test src/lib/assistant-history.test.ts` uses fake-indexeddb
to exercise migration, round trips, project/condition isolation, context bounds,
write order, corrupt legacy data, and failure/retry handling. Also run
`pnpm typecheck`, `pnpm lint`, and `pnpm build`. Context and route tests cover
thresholds, repeated compaction, non-integrated denial, untrusted excerpt memory,
and oversized-context rejection without provider calls.

Manual check in an integrated-AI project:

1. Send more than twelve messages. Open History, search an earlier phrase, load
   older messages and return to chat. Reload and verify the originals remain.
2. Type in the composer: the estimated ring should update. Enter sends;
   Shift+Enter inserts a line break.
3. Continue until usage reaches 80%, then send. Context should shrink and display
   “Older context compacted”; originals must remain in History after reload.
   The focused tests exercise this threshold without making paid provider calls.
4. Verify an oversized model receives an actionable error without losing chat.
