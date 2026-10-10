import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";

import { assistantHistoryKey, readAssistantHistory, writeAssistantHistory, type AssistantTurn } from "@/lib/assistant-history";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => store.clear(),
  };
}

describe("assistant history", () => {
  beforeEach(() => vi.stubGlobal("window", { localStorage: memoryStorage(), indexedDB: new IDBFactory() }));
  afterEach(() => vi.unstubAllGlobals());

  it("deletes messages and clears context without stale writes resurrecting them", async () => {
    const turns: AssistantTurn[] = ["one", "two"].map(id => ({ id, role: "learner", kind: "question", text: id, at: "2026-09-15T00:00:00Z" }));
    await writeAssistantHistory("delete-test", "integrated_ai", turns, [], { summary: "one two", compactions: 1 });
    await writeAssistantHistory("delete-test", "integrated_ai", turns, [], undefined, "one");
    let saved = await readAssistantHistory("delete-test", "integrated_ai");
    expect(saved.thread.map(t => t.id)).toEqual(["two"]);
    expect(saved.context?.summary).toBe("");
    await writeAssistantHistory("delete-test", "integrated_ai", turns, [], { summary: "one two", compactions: 1 });
    saved = await readAssistantHistory("delete-test", "integrated_ai");
    expect(saved.thread.map(t => t.id)).toEqual(["two"]);
    expect(saved.context?.summary).toBe("");
    await writeAssistantHistory("delete-test", "integrated_ai", saved.thread, saved.history, saved.context, "all");
    await writeAssistantHistory("delete-test", "integrated_ai", turns, [], { summary: "stale", compactions: 1 });
    saved = await readAssistantHistory("delete-test", "integrated_ai");
    expect(saved.thread).toEqual([]);
    expect(saved.history).toEqual([]);
    expect(saved.context?.summary).toBe("");
  });

  it("round-trips a bounded project thread and prompt history", async () => {
    const thread: AssistantTurn[] = [{ id: "turn-1", role: "learner", kind: "question", text: "What changes the stock?", at: "2026-09-14T00:00:00.000Z" }];
    await writeAssistantHistory("project-1", "integrated_ai", thread, [{ role: "user", content: "What changes the stock?" }]);
    expect(await readAssistantHistory("project-1", "integrated_ai")).toEqual({ thread, history: [{ role: "user", content: "What changes the stock?" }] });
    expect(window.localStorage.getItem(assistantHistoryKey("project-1"))).toBeNull();
  });

  it("does not carry history across study conditions or projects", async () => {
    await writeAssistantHistory("project-1", "integrated_ai", [], [{ role: "user", content: "private" }]);
    expect(await readAssistantHistory("project-1", "external_ai")).toEqual({ thread: [], history: [] });
    expect(await readAssistantHistory("project-2", "integrated_ai")).toEqual({ thread: [], history: [] });
  });

  it("ignores corrupt or invalid local data", async () => {
    window.localStorage.setItem(assistantHistoryKey("project-1"), "{not json");
    expect(await readAssistantHistory("project-1", "integrated_ai")).toEqual({ thread: [], history: [] });
    window.localStorage.setItem(assistantHistoryKey("project-2"), JSON.stringify({ version: 1, condition: "integrated_ai", thread: [{ junk: true }], history: [{ role: "system", content: "no" }] }));
    expect(await readAssistantHistory("project-2", "integrated_ai")).toEqual({ thread: [], history: [] });
  });

  it("keeps guide replies with their highlights, trimming text and dropping malformed turns", async () => {
    const guide = { id: "g1", role: "guide", text: "  Look at Infected.  ", highlightNames: ["Infected"], highlightReason: "  the stock  ", source: "gemini", model: "gemini-3.6-flash", at: "2026-10-01T00:00:00Z" };
    window.localStorage.setItem(assistantHistoryKey("guide"), JSON.stringify({
      version: 2,
      condition: "integrated_ai",
      context: { summary: "earlier talk", compactions: 2.7 },
      deletedIds: ["old", 4],
      thread: [
        guide,
        { ...guide, id: "g2", source: "someone-else" },
        { ...guide, id: "g5", highlightNames: ["Infected", 3] },
        { ...guide, id: "g3", text: "   " },
        { ...guide, id: "g4", highlightReason: " " },
        { id: "l1", role: "learner", kind: "chat", text: "unknown kind", at: "2026-10-01T00:00:00Z" },
        { id: "", role: "learner", kind: "question", text: "no id", at: "2026-10-01T00:00:00Z" },
      ],
      history: [{ role: "assistant", content: "  hi  " }, { role: "user", content: " " }],
    }));
    const saved = await readAssistantHistory("guide", "integrated_ai");
    expect(saved.thread).toEqual([
      { id: "g1", role: "guide", text: "Look at Infected.", highlightNames: ["Infected"], highlightReason: "the stock", source: "gemini", model: "gemini-3.6-flash", at: "2026-10-01T00:00:00Z" },
      { id: "g4", role: "guide", text: "Look at Infected.", highlightNames: ["Infected"], source: "gemini", model: "gemini-3.6-flash", at: "2026-10-01T00:00:00Z" },
    ]);
    expect(saved.history).toEqual([{ role: "assistant", content: "hi" }]);
    expect(saved.context).toEqual({ summary: "earlier talk", compactions: 2 });
    expect(saved.deletedIds).toEqual(["old"]);
  });

  it("migrates existing history once and retains the legacy backup", async () => {
    const legacy = JSON.stringify({ version: 1, condition: "integrated_ai", thread: [], history: [{ role: "user", content: "old message" }] });
    window.localStorage.setItem(assistantHistoryKey("p"), legacy);
    expect((await readAssistantHistory("p", "integrated_ai")).history[0].content).toBe("old message");
    await writeAssistantHistory("p", "integrated_ai", [], []);
    expect(await readAssistantHistory("p", "integrated_ai")).toEqual({ thread: [], history: [] });
    expect(window.localStorage.getItem(assistantHistoryKey("p"))).toBe(legacy);
  });

  it("preserves write order and the separate context limit", async () => {
    const messages = Array.from({ length: 20 }, (_, i) => ({ role: "user" as const, content: `message ${i}` }));
    const first = writeAssistantHistory("p", "integrated_ai", [], []);
    const second = writeAssistantHistory("p", "integrated_ai", [], messages);
    await Promise.all([first, second]);
    expect((await readAssistantHistory("p", "integrated_ai")).history).toEqual(messages);
  });

  it("reports storage failures without destroying legacy data and can retry", async () => {
    window.localStorage.setItem(assistantHistoryKey("p"), "backup");
    const open = vi.spyOn(window.indexedDB, "open").mockImplementation(() => { throw new Error("unavailable"); });
    await expect(readAssistantHistory("p", "integrated_ai")).rejects.toThrow("unavailable");
    await expect(writeAssistantHistory("p", "integrated_ai", [], [])).rejects.toThrow("unavailable");
    expect(window.localStorage.getItem(assistantHistoryKey("p"))).toBe("backup");
    open.mockRestore();
    await expect(writeAssistantHistory("p", "integrated_ai", [], [])).resolves.toBeUndefined();
  });

  it("retains the full transcript across compaction, reloads and stale-tab writes", async () => {
    const thread: AssistantTurn[] = Array.from({ length: 80 }, (_, i) => ({ id: `turn-${i}`, role: "learner", kind: "question", text: `${i} ${"long text ".repeat(180)}`.trim(), at: new Date(i * 1000).toISOString() }));
    await writeAssistantHistory("p", "integrated_ai", thread, [], { summary: "Learner: prior question", compactions: 1 });
    const loaded = await readAssistantHistory("p", "integrated_ai");
    expect(loaded.thread).toEqual(thread);
    expect(loaded.context).toEqual({ summary: "Learner: prior question", compactions: 1 });
    await writeAssistantHistory("p", "integrated_ai", thread.slice(0, 12), []);
    expect((await readAssistantHistory("p", "integrated_ai")).thread).toEqual(thread);
  });
});
