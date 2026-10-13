import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => {
  const handlers = new Map<string, Array<(message?: unknown) => void>>();
  const query: Record<string, ReturnType<typeof vi.fn>> = {};
  return {
    handlers,
    query,
    rpc: vi.fn(),
    realtime: {
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
      disconnect: vi.fn(),
      on: vi.fn((event: string, handler: (message?: unknown) => void) => handlers.set(event, [...(handlers.get(event) ?? []), handler])),
      off: vi.fn((event: string, handler: (message?: unknown) => void) => handlers.set(event, (handlers.get(event) ?? []).filter((candidate) => candidate !== handler))),
    },
  };
});
let configured = true;
vi.mock("@/lib/insforge-browser", () => ({
  getInsForgeBrowserClient: () => (configured ? { database: { rpc: client.rpc, from: client.query.from }, realtime: client.realtime } : null),
}));

import { attachPublicCreators, cloudClient, configureCloudProject, createCloudProject, listCloudProjects, loadCloudProjectSettings, mergeRecentProjectRows, orderViewedSharedProjects, recordStudyEvent, watchCloud, type ProjectRow } from "@/lib/cloud-projects";

function chainableQuery(result: { data: unknown; error: { message: string } | null }) {
  for (const name of ["from", "select", "order", "range", "eq", "in", "single"]) client.query[name] = vi.fn(() => client.query);
  // The final await resolves the query; every step returns the same chain.
  (client.query as unknown as { then: (resolve: (value: unknown) => void) => void }).then = (resolve) => resolve(result);
}

beforeEach(() => {
  vi.clearAllMocks();
  client.handlers.clear();
  configured = true;
});

describe("cloud project calls", () => {
  it("refuses to work when cloud storage is not configured", () => {
    configured = false;
    expect(() => cloudClient()).toThrow("Cloud storage is not configured.");
  });

  it("creates a project, then stores its time bounds in a second call", async () => {
    client.rpc.mockResolvedValue({ data: null, error: null });
    await expect(createCloudProject("p1", "Thu Flu", { timeUnit: "month" })).resolves.toEqual({ settingsSaved: true });
    expect(client.rpc.mock.calls).toEqual([
      ["studio_create_project", { project_id: "p1", project_title: "Thu Flu" }],
      ["studio_configure_project", { project_id: "p1", settings: { model_settings: { timeUnit: "month" } } }],
    ]);
  });

  it("still creates the project on an older backend that cannot store time bounds", async () => {
    client.rpc.mockResolvedValueOnce({ data: "p1", error: null }).mockResolvedValueOnce({ data: null, error: { message: "unknown setting" } });
    await expect(createCloudProject("p1", "Old backend", {})).resolves.toEqual({ settingsSaved: false });
  });

  it("surfaces backend errors from configuration and event recording", async () => {
    client.rpc.mockResolvedValueOnce({ data: null, error: { message: "not allowed" } });
    await expect(configureCloudProject("p1", { privacy: "shared" })).rejects.toThrow("not allowed");
    client.rpc.mockResolvedValueOnce({ data: null, error: null });
    await recordStudyEvent("p1", "simulation", 2);
    expect(client.rpc).toHaveBeenLastCalledWith("studio_record_event", expect.objectContaining({ project_id: "p1", kind: "simulation", errors: 2 }));
    client.rpc.mockResolvedValueOnce({ data: null, error: null });
    await recordStudyEvent("p1", "guide_request");
    expect(client.rpc.mock.lastCall?.[1]).toMatchObject({ errors: null });
  });

  it("lists projects 50 at a time, optionally for one owner or with one row of look-ahead", async () => {
    chainableQuery({ data: [{ id: "a" }], error: null });
    await expect(listCloudProjects()).resolves.toEqual([{ id: "a" }]);
    expect(client.query.range).toHaveBeenLastCalledWith(0, 49);
    expect(client.query.eq).not.toHaveBeenCalled();
    await listCloudProjects(2, "owner-1", true);
    expect(client.query.range).toHaveBeenLastCalledWith(100, 150);
    expect(client.query.eq).toHaveBeenLastCalledWith("owner_id", "owner-1");
    chainableQuery({ data: null, error: { message: "offline" } });
    await expect(listCloudProjects()).rejects.toThrow("offline");
  });

  it("loads only the settings needed to update collaborators' simulation controls", async () => {
    const settings = { model_settings: { timeUnit: "week", initialTime: 0, finalTime: 40, timeStep: 0.5 }, condition: "integrated_ai", task_version: "inventory-v1" };
    chainableQuery({ data: settings, error: null });
    await expect(loadCloudProjectSettings("p1")).resolves.toEqual(settings);
    expect(client.query.select).toHaveBeenCalledWith("model_settings,condition,task_version");
    expect(client.query.eq).toHaveBeenCalledWith("id", "p1");
    chainableQuery({ data: null, error: { message: "offline" } });
    await expect(loadCloudProjectSettings("p1")).rejects.toThrow("offline");
  });

  it("puts viewed shared projects first, deduplicates owned projects, and drops history made private", () => {
    const row = (id: string, privacy: ProjectRow["privacy"], owner_id = "someone") => ({ id, owner_id, privacy }) as ProjectRow;
    const viewed = orderViewedSharedProjects(["shared-b", "private-now", "shared-a"], [row("shared-a", "shared"), row("private-now", "private"), row("shared-b", "shared")]);
    expect(viewed.map((project) => project.id)).toEqual(["shared-b", "shared-a"]);
    const merged = mergeRecentProjectRows(viewed, [row("shared-a", "shared", "me"), row("mine", "private", "me")]);
    expect(merged.map((project) => project.id)).toEqual(["shared-b", "shared-a", "mine"]);
  });

  it("adds only safe creator name and avatar data to shared project cards", async () => {
    chainableQuery({ data: [{ user_id: "owner-1", display_name: "Kai", avatar: "fox" }], error: null });
    const rows = [
      { id: "shared", owner_id: "owner-1", privacy: "shared" },
      { id: "private", owner_id: "owner-2", privacy: "private" },
    ] as ProjectRow[];
    await expect(attachPublicCreators(rows)).resolves.toEqual([
      { ...rows[0], creator: { name: "Kai", avatar: "fox" } },
      rows[1],
    ]);
    expect(client.query.select).toHaveBeenCalledWith("user_id,display_name,avatar");
    expect(client.query.in).toHaveBeenCalledWith("user_id", ["owner-1"]);
  });

  it("keeps listing shared projects if creator profiles are not deployed yet", async () => {
    chainableQuery({ data: null, error: { message: "relation does not exist" } });
    const rows = [{ id: "shared", owner_id: "owner-1", privacy: "shared" }] as ProjectRow[];
    await expect(attachPublicCreators(rows)).resolves.toEqual(rows);
  });
});

describe("watching for cloud changes", () => {
  const listeners = new Map<string, () => void>();
  beforeEach(() => {
    vi.useFakeTimers();
    listeners.clear();
    vi.stubGlobal("document", {
      visibilityState: "visible",
      addEventListener: (event: string, handler: () => void) => listeners.set(event, handler),
      removeEventListener: (event: string) => listeners.delete(event),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const emit = (event: string, message?: unknown) => (client.handlers.get(event) ?? []).forEach((handler) => handler(message));

  it("reports the connection and refreshes once, debounced, for changes on its own channel", async () => {
    client.realtime.subscribe.mockResolvedValue({ ok: true, channel: "project:p1", presence: { members: [] } });
    const refresh = vi.fn();
    const status = vi.fn();
    const stop = watchCloud("project:p1", "model_changed", refresh, status);
    await vi.advanceTimersByTimeAsync(0);
    expect(status).toHaveBeenCalledWith(true);
    emit("model_changed", { meta: { channel: "project:p1" } });
    emit("model_changed", { meta: { channel: "project:p1" } });
    emit("model_changed", { meta: { channel: "project:other" } });
    await vi.advanceTimersByTimeAsync(60);
    expect(refresh).toHaveBeenCalledTimes(1);
    stop();
    emit("model_changed", { meta: { channel: "project:p1" } });
    await vi.advanceTimersByTimeAsync(60);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(client.realtime.unsubscribe).toHaveBeenCalledWith("project:p1");
    expect(listeners.has("visibilitychange")).toBe(false);
  });

  it("reports offline on a failed subscribe or a disconnect, and reconnects when the tab is visible again", async () => {
    client.realtime.subscribe.mockRejectedValueOnce(new Error("socket down")).mockResolvedValue({ ok: false, channel: "c", error: { message: "denied" } });
    const status = vi.fn();
    const refresh = vi.fn();
    const stop = watchCloud("c", "changed", refresh, status);
    await vi.advanceTimersByTimeAsync(0);
    expect(status).toHaveBeenLastCalledWith(false);
    emit("disconnect");
    emit("connect_error");
    expect(status).toHaveBeenLastCalledWith(false);
    listeners.get("visibilitychange")?.();
    await vi.advanceTimersByTimeAsync(60);
    expect(client.realtime.subscribe).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(1);
    stop();
  });
});
