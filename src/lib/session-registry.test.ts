import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  deleteLocalSession, listLocalSessions, readLocalModelSettings, readLocalSessionTitle, rememberLocalSession,
  sessionSettingsKey, setLocalSessionPrivacy, updateLocalSessionParticipants, updateLocalSessionSnapshot, writeLocalModelSettings,
  type SessionPerson,
} from "@/lib/session-registry";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    store,
    get length() { return store.size; },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
  };
}

const ann: SessionPerson = { id: "u-ann", name: "Ann", email: "ANN@Example.test", avatar: "cat", color: "#2DA66E" };
const snapshot = (id: string, data: Record<string, unknown>) => window.localStorage.setItem(`utc2704:session:${encodeURIComponent(id)}`, JSON.stringify(data));

describe("local project registry", () => {
  let storage: ReturnType<typeof memoryStorage>;
  beforeEach(() => {
    storage = memoryStorage();
    vi.stubGlobal("window", { localStorage: storage });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("remembers projects newest first and reads their counts from the saved model", () => {
    rememberLocalSession({ sessionId: "a", title: "Alpha", updatedAt: "2026-10-01T00:00:00.000Z" });
    rememberLocalSession({ sessionId: "b", title: "Beta", updatedAt: "2026-10-02T00:00:00.000Z" });
    snapshot("a", { title: "Alpha saved", revision: 3.7, updatedAt: "2026-10-03T00:00:00.000Z", nodes: [{ id: "n", label: "N", kind: "variable", x: 0, y: 0 }], edges: [] });
    const projects = listLocalSessions();
    expect(projects.map((project) => [project.sessionId, project.title, project.revision, project.nodeCount])).toEqual([["a", "Alpha saved", 3, 1], ["b", "Beta", 0, 0]]);
    expect(readLocalSessionTitle("b")).toBe("Beta");
    expect(readLocalSessionTitle("missing")).toBeNull();
  });

  it("finds projects that only exist as a saved model, and names untitled ones", () => {
    snapshot("session-xy7", { nodes: [], edges: [] });
    expect(listLocalSessions()).toMatchObject([{ sessionId: "session-xy7", title: "Project XY7", privacy: "private" }]);
  });

  it("renames titles from the old default scheme and keeps custom ones", () => {
    rememberLocalSession({ sessionId: "session-ab12", title: "Session AB-12" });
    rememberLocalSession({ sessionId: "c", title: "My flu model" });
    expect(listLocalSessions().map((project) => project.title).sort()).toEqual(["My flu model", "Project AB12"]);
  });

  it("drops arrows whose ends are missing from a saved model, but keeps arrows into a flow", () => {
    snapshot("m", {
      nodes: [{ id: "s", label: "S", kind: "stock", x: 0, y: 0 }, { id: "v", label: "V", kind: "variable", x: 0, y: 0 }, { id: "bad", label: 1 }],
      edges: [{ id: "flow", from: "s", to: "s2", kind: "flow" }, { id: "ok", from: "v", to: "s" }, { id: "into-flow", from: "v", to: "flow" }, { id: "dangling", from: "v", to: "gone" }, { nope: true }],
    });
    rememberLocalSession({ sessionId: "m", title: "M" });
    const [project] = listLocalSessions();
    expect(project.nodes.map((node) => node.id)).toEqual(["s", "v"]);
    // The flow itself ends at a missing stock and is dropped; the arrow into it is still kept.
    expect(project.edges.map((edge) => edge.id)).toEqual(["ok", "into-flow"]);
  });

  it("records members, the creator and privacy, and normalizes people", () => {
    rememberLocalSession({ sessionId: "p", title: "P" });
    updateLocalSessionParticipants("p", [ann, { ...ann, id: "", name: "Nobody" } as SessionPerson], ann);
    updateLocalSessionParticipants("unknown", [ann]);
    setLocalSessionPrivacy("p", "shared");
    const [project] = listLocalSessions();
    expect(project.members).toEqual([{ ...ann, email: "ann@example.test" }]);
    expect(project.createdBy?.email).toBe("ann@example.test");
    expect(project.privacy).toBe("shared");
    expect(JSON.parse(storage.getItem(sessionSettingsKey("p"))!)).toMatchObject({ privacy: "shared" });
  });

  it("updates counts from the editor's snapshot and keeps privacy", () => {
    rememberLocalSession({ sessionId: "s", title: "S" });
    updateLocalSessionSnapshot({ sessionId: "s", title: "S2", revision: 4, updatedAt: "2026-10-05T00:00:00.000Z", nodeCount: 7, edgeCount: 2 }, "shared");
    expect(listLocalSessions()[0]).toMatchObject({ title: "S2", revision: 4, nodeCount: 7, edgeCount: 2 });
  });

  it("stores and reads the project's time settings beside its privacy", () => {
    expect(readLocalModelSettings("t")).toBeNull();
    setLocalSessionPrivacy("t", "shared");
    writeLocalModelSettings("t", { timeUnit: "month", initialTime: 0, finalTime: 6, timeStep: 0.0625 });
    expect(readLocalModelSettings("t")).toEqual({ timeUnit: "month", initialTime: 0, finalTime: 6, timeStep: 0.0625 });
    expect(JSON.parse(storage.getItem(sessionSettingsKey("t"))!).privacy).toBe("shared");
  });

  it("deletes a project with its model and settings", () => {
    rememberLocalSession({ sessionId: "d", title: "D" });
    snapshot("d", { nodes: [], edges: [] });
    writeLocalModelSettings("d", { timeUnit: "year", initialTime: 0, finalTime: 10, timeStep: 1 });
    deleteLocalSession("d");
    expect(listLocalSessions()).toEqual([]);
    expect(storage.store.size).toBe(1); // only the (now empty) index remains
  });

  it("survives corrupt storage without losing the dashboard", () => {
    storage.setItem("utc2704:sessions", "{bad");
    storage.setItem(sessionSettingsKey("x"), "{bad");
    storage.setItem("utc2704:session:x", "{bad");
    storage.setItem("utc2704:session:%E0%A4%A", "{}");
    expect(listLocalSessions()).toMatchObject([{ sessionId: "x", privacy: "private" }]);
    expect(readLocalModelSettings("x")).toBeNull();
    storage.setItem("utc2704:sessions", JSON.stringify({ not: "an array" }));
    expect(readLocalSessionTitle("x")).toBeNull();
  });

  it("keeps the dashboard usable when storage refuses writes", () => {
    vi.stubGlobal("window", { localStorage: { ...storage, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("blocked"); } } });
    expect(() => {
      rememberLocalSession({ sessionId: "q", title: "Q" });
      setLocalSessionPrivacy("q", "shared");
      writeLocalModelSettings("q", { timeUnit: "day", initialTime: 0, finalTime: 1, timeStep: 1 });
      deleteLocalSession("q");
    }).not.toThrow();
  });
});

describe("local project registry without a browser", () => {
  it("does nothing during server rendering", () => {
    expect(listLocalSessions()).toEqual([]);
    expect(readLocalSessionTitle("a")).toBeNull();
    expect(readLocalModelSettings("a")).toBeNull();
    expect(() => { rememberLocalSession({ sessionId: "a", title: "A" }); deleteLocalSession("a"); setLocalSessionPrivacy("a", "shared"); writeLocalModelSettings("a", { timeUnit: "day", initialTime: 0, finalTime: 1, timeStep: 1 }); updateLocalSessionParticipants("a", []); }).not.toThrow();
  });
});
