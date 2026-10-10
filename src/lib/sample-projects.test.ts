import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { THU_FLU_SAMPLE_ID, THU_FLU_SAMPLE_TITLE, seedLocalSampleProjects } from "@/lib/sample-projects";
import { deleteLocalSession, listLocalSessions, readLocalModelSettings } from "@/lib/session-registry";

/** A Storage good enough for the session registry, installed as window.localStorage. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() { return items.size; },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => { items.delete(key); },
    setItem: (key, value) => { items.set(key, String(value)); },
  };
}

describe("local sample projects", () => {
  let storage: Storage;
  beforeEach(() => {
    storage = memoryStorage();
    (globalThis as { window?: unknown }).window = { localStorage: storage };
  });
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it("adds Thu Flu with Vensim's time settings the first time", () => {
    expect(seedLocalSampleProjects(storage)).toBe(true);
    const project = listLocalSessions().find((session) => session.sessionId === THU_FLU_SAMPLE_ID);
    expect(project).toMatchObject({ title: THU_FLU_SAMPLE_TITLE, nodeCount: 13, edgeCount: 13 });
    expect(project?.nodes.find((node) => node.kind === "shadow")).toMatchObject({ label: "Time", shadowOf: "__time__" });
    expect(project?.nodes.filter((node) => node.kind === "loop").map((node) => node.loopDirection)).toEqual(["clockwise", "counterclockwise", "counterclockwise"]);
    expect(readLocalModelSettings(THU_FLU_SAMPLE_ID)).toEqual({ timeUnit: "month", initialTime: 0, finalTime: 6, timeStep: 0.0625 });
  });

  it("seeds once, and a deleted sample stays deleted", () => {
    seedLocalSampleProjects(storage);
    expect(seedLocalSampleProjects(storage)).toBe(false);
    deleteLocalSession(THU_FLU_SAMPLE_ID);
    expect(seedLocalSampleProjects(storage)).toBe(false);
    expect(listLocalSessions().some((session) => session.sessionId === THU_FLU_SAMPLE_ID)).toBe(false);
  });

  it("never overwrites a Thu Flu project that is already on this browser", () => {
    const existing = JSON.stringify({ sessionId: THU_FLU_SAMPLE_ID, title: "My edited Thu Flu", nodes: [], edges: [], revision: 7, updatedAt: "2026-10-01T00:00:00.000Z" });
    storage.setItem(`utc2704:session:${THU_FLU_SAMPLE_ID}`, existing);
    seedLocalSampleProjects(storage);
    expect(storage.getItem(`utc2704:session:${THU_FLU_SAMPLE_ID}`)).toBe(existing);
  });

  it("does nothing without browser storage (server rendering)", () => {
    delete (globalThis as { window?: unknown }).window;
    expect(seedLocalSampleProjects()).toBe(false);
  });
});
