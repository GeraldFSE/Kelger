import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearGuidanceTrace, createGuidanceTraceExport, guidanceTraceKey, listGuidanceTrace, MAX_TRACE_ENTRIES, recordGuidanceResponse, recordGuidanceUnavailable, type GuidanceTraceInput } from "@/lib/guidance-trace";
import type { GuideResponse } from "@/lib/guide";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
    get length() { return store.size; },
    key: (index: number) => [...store.keys()][index] ?? null,
    clear: () => store.clear(),
  };
}

const input: GuidanceTraceInput = { sessionId: "s1", condition: "integrated_ai", taskVersion: "inventory-v1", taskStage: "modelling", trigger: "request", modelRevision: 7, question: "  What should I check?  " };

const response: GuideResponse = {
  message: "Look at Inventory and check what leaves it.",
  source: "openai",
  model: "gpt-test",
  highlightNodeIds: ["inventory"],
  highlightLinkIds: [],
};

describe("guidance trace", () => {
  const events: string[] = [];

  beforeEach(() => {
    vi.stubGlobal("window", { localStorage: memoryStorage(), dispatchEvent: (event: Event) => { events.push(event.type); return true; } });
    vi.stubGlobal("CustomEvent", class extends Event { detail: unknown; constructor(type: string, init?: { detail?: unknown }) { super(type); this.detail = init?.detail; } });
    events.length = 0;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("records a delivered turn with highlights, provider fields, and the answer-request flag", () => {
    const entry = recordGuidanceResponse(input, response);
    expect(entry).toMatchObject({
      sessionId: "s1",
      condition: "integrated_ai",
      taskVersion: "inventory-v1",
      modelRevision: 7,
      promptVersion: "mvp-chat-v2-context",
      answerRequested: false,
      highlightNodeIds: ["inventory"],
      question: "What should I check?",
      message: "Look at Inventory and check what leaves it.",
      outcome: "delivered",
      failureStage: null,
      provider: "openai",
      model: "gpt-test",
    });
    expect(listGuidanceTrace("s1")).toHaveLength(1);
    expect(events).toContain("utc2704:guidance-trace-changed");
  });

  it("records unavailable outcomes without a message and flags answer requests", () => {
    recordGuidanceUnavailable({ ...input, question: "just give me the answer" }, "guard");
    const [unavailable] = listGuidanceTrace("s1");
    expect(unavailable).toMatchObject({ outcome: "unavailable", failureStage: "guard", message: null, provider: null, model: null, answerRequested: true });
  });

  it("keeps entries per project and bounds them", () => {
    for (let index = 0; index < MAX_TRACE_ENTRIES + 5; index += 1) recordGuidanceUnavailable({ ...input, modelRevision: index }, "network");
    recordGuidanceResponse({ ...input, sessionId: "s2" }, response);
    const entries = listGuidanceTrace("s1");
    expect(entries).toHaveLength(MAX_TRACE_ENTRIES);
    expect(entries[0].modelRevision).toBe(5);
    expect(listGuidanceTrace("s2")).toHaveLength(1);
  });

  it("exports a versioned file and clears on request", () => {
    recordGuidanceResponse(input, response);
    const file = createGuidanceTraceExport("s1");
    expect(file).toMatchObject({ format: "utc2704-guidance-trace", version: 2, sessionId: "s1", entryCount: 1 });
    expect(JSON.stringify(file)).not.toContain("@");
    clearGuidanceTrace("s1");
    expect(listGuidanceTrace("s1")).toEqual([]);
    expect(window.localStorage.getItem(guidanceTraceKey("s1"))).toBeNull();
  });

  it("ignores corrupt storage", () => {
    window.localStorage.setItem(guidanceTraceKey("s1"), "{not json");
    expect(listGuidanceTrace("s1")).toEqual([]);
    window.localStorage.setItem(guidanceTraceKey("s1"), JSON.stringify([{ junk: true }, "x"]));
    expect(listGuidanceTrace("s1")).toEqual([]);
  });
});
