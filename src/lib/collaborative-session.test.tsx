// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CloudProject } from "@/lib/cloud-projects";
import type { GraphNode } from "@/lib/demo-model";

// Only the network edge is stubbed: the hook, save buffer, retry logic and
// operation encoding all run for real.
const cloud = vi.hoisted(() => ({
  cloudRpc: vi.fn(),
  loadCloudProject: vi.fn(),
  loadCloudRevision: vi.fn(),
  watchCloud: vi.fn(() => () => {}),
}));
vi.mock("@/lib/cloud-projects", () => cloud);
vi.mock("@/lib/insforge", () => ({ getInsForgeClient: () => null }));

import { useCollaborativeSession } from "@/lib/collaborative-session";

const stock: GraphNode = { id: "stock", label: "Deer", kind: "stock", x: 2600, y: 1700, detail: "", equation: "10" };

function project(overrides: Partial<CloudProject> = {}): CloudProject {
  return {
    sessionId: "p1", title: "Deer", revision: 7, updatedAt: "2026-10-12T00:00:00.000Z",
    nodes: [stock], edges: [], privacy: "private", condition: "no_ai", taskVersion: "inventory-v1",
    researchConsent: false, isOwner: true, canEdit: true, ...overrides,
  };
}

const posted: unknown[] = [];
class RecordingChannel {
  constructor(public name: string) {}
  postMessage(message: unknown) { posted.push(message); }
  addEventListener() {}
  close() {}
}

function sentOperations() {
  return cloud.cloudRpc.mock.calls
    .filter(([name]) => name === "studio_apply_operation")
    .map(([, args]) => (args as { operation: Record<string, unknown> }).operation);
}

async function mount(cloudProject = project()) {
  const hook = renderHook(() => useCollaborativeSession("p1", cloudProject, "user-1"));
  await act(async () => { await Promise.resolve(); });
  return hook;
}

beforeEach(() => {
  vi.useFakeTimers();
  posted.length = 0;
  vi.stubGlobal("BroadcastChannel", RecordingChannel);
  window.localStorage.clear();
  let revision = 7;
  cloud.cloudRpc.mockImplementation(async (name: string) => (name === "studio_apply_operation" ? ++revision : undefined));
  cloud.loadCloudRevision.mockImplementation(async () => revision);
  cloud.loadCloudProject.mockImplementation(async () => project({ revision }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("cloud-only collaborative session", () => {
  it("opens on the cloud project's model and reports offline without a realtime client", async () => {
    const { result } = await mount();
    expect(result.current.nodes).toEqual([stock]);
    expect(result.current.title).toBe("Deer");
    expect(result.current.revision).toBe(7);
    expect(result.current.status).toBe("offline");
    expect(result.current.saveState).toBe("saved");
  });

  it("saves an added node through studio_apply_operation on the acknowledged revision", async () => {
    const { result } = await mount();
    const added: GraphNode = { id: "rate", label: "Birth rate", kind: "variable", x: 2700, y: 1700, detail: "" };
    act(() => result.current.addNode(added));
    expect(result.current.nodes.map((node) => node.id)).toEqual(["stock", "rate"]);
    expect(result.current.saveState).toBe("saving");

    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    const [operation] = sentOperations();
    expect(operation).toMatchObject({ kind: "add_node", sessionId: "p1", schemaVersion: 1, baseRevision: 7, revision: 8, node: added });
    expect(result.current.saveState).toBe("saved");
  });

  it("sends a cleared field as null so the server removes it", async () => {
    const { result } = await mount();
    act(() => result.current.updateNode("stock", { equation: undefined }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(sentOperations()[0]).toMatchObject({ kind: "update_node", nodeId: "stock", nodePatch: { equation: null } });
  });

  it("combines rapid moves into one save that keeps the final position", async () => {
    const { result } = await mount();
    act(() => result.current.moveNodes([{ nodeId: "stock", position: { x: 2616, y: 1700 } }]));
    act(() => result.current.moveNodes([{ nodeId: "stock", position: { x: 2640, y: 1716 } }]));
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    const moves = sentOperations();
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ kind: "move_nodes", nodePositions: [{ nodeId: "stock", position: { x: 2640, y: 1716 } }] });
  });

  it("keeps a recovery draft of the model in this browser", async () => {
    const { result } = await mount();
    act(() => result.current.updateTitle("Deer herd"));
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    const draft = JSON.parse(window.localStorage.getItem("utc2704:session:p1") ?? "null");
    expect(draft).toMatchObject({ sessionId: "p1", title: "Deer herd", nodes: [stock] });
  });

  it("never sends graph changes between tabs, only presence", async () => {
    const { result } = await mount();
    act(() => result.current.addNode({ id: "n2", label: "Food", kind: "variable", x: 2500, y: 1600, detail: "" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    const types = posted.map((message) => (message as { type: string }).type);
    expect(types).toContain("presence_request");
    expect(types.some((type) => ["operation", "snapshot", "state_request"].includes(type))).toBe(false);
  });

  it("ignores edits on a read-only project", async () => {
    const { result } = await mount(project({ canEdit: false }));
    act(() => result.current.addNode({ id: "n2", label: "Food", kind: "variable", x: 0, y: 0, detail: "" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(result.current.nodes).toEqual([stock]);
    expect(sentOperations()).toEqual([]);
  });

  it("stops saving after a failure and keeps the draft for export", async () => {
    cloud.cloudRpc.mockRejectedValueOnce(new Error("new row violates check constraint"));
    const { result } = await mount();
    act(() => result.current.updateTitle("Broken"));
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(result.current.cloudError).toContain("new row violates check constraint");
    expect(result.current.cloudError).toContain("Your draft remains on this device");

    expect(sentOperations()).toHaveLength(1);

    act(() => result.current.updateTitle("Ignored"));
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    // Only the failed attempt: nothing is sent once a save has failed.
    expect(sentOperations()).toHaveLength(1);
    expect(result.current.title).toBe("Broken");
  });

  it("keeps the project's own title when a model file is imported", async () => {
    const { result } = await mount();
    act(() => result.current.importSnapshot({ title: "Someone else's file", nodes: [{ ...stock, id: "imported" }], edges: [] }));
    expect(result.current.title).toBe("Deer");
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(sentOperations()[0]).toMatchObject({ kind: "import_snapshot", snapshot: { title: "Deer", nodes: [{ id: "imported" }] } });
  });

  it("flushes pending edits and returns the server's model at a run boundary", async () => {
    const { result } = await mount();
    act(() => result.current.updateTitle("Deer herd"));
    let confirmed: CloudProject | null = null;
    await act(async () => { confirmed = await result.current.flushCloud(); });
    expect(sentOperations()).toHaveLength(1);
    expect(confirmed).toMatchObject({ sessionId: "p1", revision: 8 });
  });
});
