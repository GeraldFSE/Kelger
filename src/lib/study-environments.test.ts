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

  it("starts every user in No AI when a project has no provision", () => {
    expect(getStudyCondition("project-1", "user-1")).toBe("no_ai");
    expect(getStudyCondition("project-1", "user-2")).toBe("no_ai");
  });

  it("uses the project provision for every user in that project", () => {
    setStudyAssignment("project-1", "integrated_ai");
    expect(getStudyCondition("project-1", "user-1")).toBe("integrated_ai");
    expect(getStudyCondition("project-1", "user-2")).toBe("integrated_ai");
  });

  it("does not read legacy user-level assignments", () => {
    window.localStorage.setItem("utc2704:study-config", JSON.stringify({ userAssignments: { "user-1": { userId: "user-1", condition: "integrated_ai", updatedAt: "2026-09-14T00:00:00.000Z" } } }));
    expect(getStudyCondition("project-1", "user-1")).toBe("no_ai");
  });
});
