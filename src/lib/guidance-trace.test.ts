import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearGuidanceTrace, createGuidanceTraceExport, guidanceTraceKey, listGuidanceTrace, MAX_TRACE_ENTRIES, recordGuidanceResponse, recordGuidanceUnavailable, type GuidanceTraceInput } from "@/lib/guidance-trace";
import type { InterventionResponse } from "@/lib/intervention";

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

const response: InterventionResponse = {
  decision: { action: "next_step", targetNodeIds: ["inventory"], targetLinkIds: [], allowedNodeIds: ["inventory", "supplier"], allowedLinkIds: ["deliveries"], rung: 0, focus: { code: "stock_no_flows", severity: "warning", message: "Inventory has no inflow or outflow." }, reasonCodes: ["explicit_request"], cooldownMs: 0, policyVersion: "local-rules-v2" },
  message: "Look at Inventory and check what leaves it.",
  source: "openai",
  model: "gpt-test",
  highlightNodeIds: ["inventory"],
  highlightLinkIds: [],
  promptType: "next_step",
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

  it("records a delivered turn with policy, targets, highlights, and provider fields", () => {
    const entry = recordGuidanceResponse(input, response);
    expect(entry).toMatchObject({
      sessionId: "s1",
      condition: "integrated_ai",
      taskVersion: "inventory-v1",
      modelRevision: 7,
      policyVersion: "local-rules-v2",
      action: "next_step",
      promptType: "next_step",
      rung: 0,
      targetNodeIds: ["inventory"],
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

  it("records observed and unavailable outcomes without a message", () => {
    recordGuidanceResponse(input, { ...response, message: null, promptType: null, source: "policy", model: undefined });
    recordGuidanceUnavailable(input, "guard");
    const [observed, unavailable] = listGuidanceTrace("s1");
    expect(observed).toMatchObject({ outcome: "observed", message: null, provider: null, model: null });
    expect(unavailable).toMatchObject({ outcome: "unavailable", failureStage: "guard", action: "observe", promptType: null });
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
    expect(file).toMatchObject({ format: "utc2704-guidance-trace", version: 1, sessionId: "s1", entryCount: 1 });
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
