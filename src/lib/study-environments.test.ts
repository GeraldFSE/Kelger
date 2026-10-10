import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getStudyAssignment, getStudyCondition } from "@/lib/study-environments";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => store.clear(),
  };
}

const legacyConfig = (assignments: unknown) => window.localStorage.setItem("utc2704:study-config", JSON.stringify({ assignments }));

describe("study condition provisioning", () => {
  beforeEach(() => vi.stubGlobal("window", { localStorage: memoryStorage(), dispatchEvent: () => true }));
  afterEach(() => vi.unstubAllGlobals());

  it("gives every user the same assistant eligibility by default", () => {
    expect(getStudyCondition("project-1", "user-1")).toBe("integrated_ai");
    expect(getStudyCondition("project-1", "user-2")).toBe("integrated_ai");
  });

  it("ignores retired project provisions for every user", () => {
    legacyConfig({ "project-1": { sessionId: "project-1", condition: "no_ai", updatedAt: "2026-09-14T00:00:00.000Z" } });
    expect(getStudyCondition("project-1", "user-1")).toBe("integrated_ai");
    legacyConfig({ "project-1": { sessionId: "project-1", condition: "external_ai", updatedAt: "2026-09-14T00:00:00.000Z" } });
    expect(getStudyCondition("project-1", "user-2")).toBe("integrated_ai");
  });

  it("does not read legacy user-level assignments", () => {
    window.localStorage.setItem("utc2704:study-config", JSON.stringify({ userAssignments: { "user-1": { userId: "user-1", condition: "integrated_ai", updatedAt: "2026-09-14T00:00:00.000Z" } } }));
    expect(getStudyCondition("project-1", "user-1")).toBe("integrated_ai");
  });

  it("still reads an older project's stored assignment for its task version, filling legacy defaults", () => {
    legacyConfig({ "project-1": { sessionId: "project-1", condition: "no_ai", updatedAt: "2026-09-14T00:00:00.000Z" } });
    expect(getStudyAssignment("project-1")).toEqual({ sessionId: "project-1", teamId: "pilot-team", condition: "no_ai", taskVersion: "inventory-v1", assignedAt: "2026-09-14T00:00:00.000Z", updatedAt: "2026-09-14T00:00:00.000Z" });
    expect(getStudyAssignment("other")).toBeNull();
  });

  it("returns nothing for missing, malformed or invalid stored data", () => {
    expect(getStudyAssignment("project-1")).toBeNull();
    window.localStorage.setItem("utc2704:study-config", "{not json");
    expect(getStudyAssignment("project-1")).toBeNull();
    legacyConfig({ "project-1": { sessionId: "project-1", condition: "made_up", updatedAt: "2026-09-14T00:00:00.000Z" } });
    expect(getStudyAssignment("project-1")).toBeNull();
    legacyConfig([]);
    expect(getStudyAssignment("project-1")).toBeNull();
  });
});

describe("study condition provisioning without a browser", () => {
  it("returns no assignment during server rendering", () => {
    expect(getStudyAssignment("project-1")).toBeNull();
  });
});
