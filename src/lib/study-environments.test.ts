import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getStudyCondition, setStudyAssignment } from "@/lib/study-environments";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => store.clear(),
  };
}

describe("study condition provisioning", () => {
  beforeEach(() => vi.stubGlobal("window", { localStorage: memoryStorage(), dispatchEvent: () => true }));
  afterEach(() => vi.unstubAllGlobals());

  it("gives every user the same assistant eligibility by default", () => {
    expect(getStudyCondition("project-1", "user-1")).toBe("integrated_ai");
    expect(getStudyCondition("project-1", "user-2")).toBe("integrated_ai");
  });

  it("ignores retired project provisions for every user", () => {
    setStudyAssignment("project-1", "no_ai");
    expect(getStudyCondition("project-1", "user-1")).toBe("integrated_ai");
    expect(getStudyCondition("project-1", "user-2")).toBe("integrated_ai");
    setStudyAssignment("project-1", "external_ai");
    expect(getStudyCondition("project-1", "user-1")).toBe("integrated_ai");
  });

  it("does not read legacy user-level assignments", () => {
    window.localStorage.setItem("utc2704:study-config", JSON.stringify({ userAssignments: { "user-1": { userId: "user-1", condition: "integrated_ai", updatedAt: "2026-09-14T00:00:00.000Z" } } }));
    expect(getStudyCondition("project-1", "user-1")).toBe("integrated_ai");
  });
});
