// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CloudProject } from "@/lib/cloud-projects";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";

// Only the network edge is stubbed: the hook, save buffer, retry logic and
// operation encoding all run for real.
const cloud = vi.hoisted(() => ({
  cloudRpc: vi.fn(),
  loadCloudProject: vi.fn(),
  loadCloudRevision: vi.fn(),
  watchCloud: vi.fn(() => () => {}),
}));
const realtimeHarness = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/cloud-projects", () => cloud);
vi.mock("@/lib/insforge", () => ({ getInsForgeClient: () => realtimeHarness.client }));

import { useCollaborativeSession } from "@/lib/collaborative-session";
import { isEstimationStale, runEstimation, type EstimationInput } from "@/lib/estimation";

const stock: GraphNode = { id: "stock", label: "Deer", kind: "stock", x: 2600, y: 1700, detail: "", equation: "10" };
const rate: GraphNode = { id: "rate", label: "Birth rate", kind: "variable", x: 2700, y: 1700, detail: "" };
const causalArrow: GraphEdge = { id: "rate-to-stock", from: "rate", to: "stock", kind: "causal", polarity: "+" };

function project(overrides: Partial<CloudProject> = {}): CloudProject {
  return {
    sessionId: "p1", title: "Deer", revision: 7, updatedAt: "2026-10-12T00:00:00.000Z",
    nodes: [stock], edges: [], privacy: "private", condition: "no_ai", taskVersion: "inventory-v1",
    researchConsent: false, isOwner: true, canEdit: true, ...overrides,
  };
}

const posted: unknown[] = [];
class RecordingChannel {
  static instances: RecordingChannel[] = [];
  listeners = new Set<(event: MessageEvent) => void>();
  constructor(public name: string) { RecordingChannel.instances.push(this); }
  postMessage(message: unknown) { posted.push(message); }
  addEventListener(_type: string, listener: (event: MessageEvent) => void) { this.listeners.add(listener); }
  emit(message: unknown) { this.listeners.forEach((listener) => listener({ data: message } as MessageEvent)); }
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
  RecordingChannel.instances = [];
  realtimeHarness.client = null;
  vi.stubGlobal("BroadcastChannel", RecordingChannel);
  window.localStorage.clear();
  let revision = 7;
  cloud.cloudRpc.mockImplementation(async (name: string) => (["studio_apply_operation", "studio_apply_parameter_estimates"].includes(name) ? ++revision : undefined));
  cloud.loadCloudRevision.mockImplementation(async () => revision);
  cloud.loadCloudProject.mockImplementation(async () => project({ revision }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("cloud-only collaborative session", () => {
  it("retains flow-sourced arrows on load, patches them and deletes them with their flow locally", async () => {
    const boundary: GraphNode = { ...stock, id: "cloud", kind: "cloud" };
    const flow: GraphEdge = { id: "flow", from: "cloud", to: "stock", kind: "flow", equation: "1" };
    const arrow: GraphEdge = { id: "information", from: "flow", to: "rate", curve: 20 };
    const original = project({ nodes: [stock, rate, boundary], edges: [arrow, flow] });
    cloud.loadCloudProject.mockResolvedValue(original);
    const { result } = await mount(original);
    expect(result.current.edges).toEqual([arrow, flow]);
    act(() => result.current.updateEdge(arrow.id, { curve: 50 }));
    expect(result.current.edges.find((edge) => edge.id === arrow.id)?.curve).toBe(50);
    act(() => result.current.deleteEdges([flow.id]));
    expect(result.current.edges).toEqual([]);
  });
  it("applies all fitted parameters as one strict operation and one undoable edit", async () => {
    const parameter = { ...rate, equation: "2", value: "2" };
    const second = { ...parameter, id: "second", label: "Second", equation: "3", value: "3" };
    const original = project({ nodes: [stock, parameter, second] });
    cloud.loadCloudProject.mockResolvedValue(original);
    const { result } = await mount(original);
    await act(async () => { await result.current.applyEstimatedParameters({ rate: 4, second: 5 }, 7, undefined, 12); });
    const calls = cloud.cloudRpc.mock.calls.filter(([name]) => name === "studio_apply_parameter_estimates");
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toMatchObject({ project_id: "p1", operation: { kind: "estimate_parameters", baseRevision: 7, expectedEstimationRevision: 12, parameterValues: { rate: 4, second: 5 } } });
    expect(result.current.nodes.find(n => n.id === "rate")?.equation).toBe("4");
    expect(result.current.nodes.find(n => n.id === "second")?.equation).toBe("5");
    act(() => { expect(result.current.undo()).toBe(true); });
    expect(result.current.nodes.find(n => n.id === "rate")?.equation).toBe("2");
    expect(result.current.nodes.find(n => n.id === "second")?.equation).toBe("3");
    act(() => { expect(result.current.redo()).toBe(true); });
    expect(result.current.nodes.find(n => n.id === "rate")?.equation).toBe("4");
    expect(result.current.nodes.find(n => n.id === "second")?.equation).toBe("5");
  });

  it("rejects stale fits and read-only application before making a parameter write", async () => {
    const original = project({ nodes: [stock, { ...rate, equation: "2" }] });
    cloud.loadCloudProject.mockResolvedValue({ ...original, revision: 8 });
    const editable = await mount(original);
    await act(async () => { await expect(editable.result.current.applyEstimatedParameters({ rate: 4 }, 7)).rejects.toThrow(/model changed/); });
    editable.unmount();
    const readonly = await mount({ ...original, canEdit: false });
    await act(async () => { await expect(readonly.result.current.applyEstimatedParameters({ rate: 4 }, 7)).rejects.toThrow(/read-only/); });
    expect(cloud.cloudRpc.mock.calls.some(([name]) => name === "studio_apply_parameter_estimates")).toBe(false);
  });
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

  it("undoes and redoes deleting a whole diagram with all of its causal arrows", async () => {
    const diagram = project({ nodes: [stock, rate], edges: [causalArrow] });
    const { result } = await mount(diagram);

    act(() => result.current.deleteElements(["stock", "rate"], ["rate-to-stock"]));
    expect(result.current.nodes).toEqual([]);
    expect(result.current.edges).toEqual([]);

    act(() => { expect(result.current.undo()).toBe(true); });
    expect(result.current.nodes).toEqual([stock, rate]);
    expect(result.current.edges).toEqual([causalArrow]);

    act(() => { expect(result.current.redo()).toBe(true); });
    expect(result.current.nodes).toEqual([]);
    expect(result.current.edges).toEqual([]);

    act(() => { expect(result.current.undo()).toBe(true); });
    expect(result.current.nodes).toEqual([stock, rate]);
    expect(result.current.edges).toEqual([causalArrow]);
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

  it("broadcasts transient node and edge selections and shows them by a named teammate", async () => {
    const { result } = await mount();
    act(() => result.current.updateSelection({ nodeIds: ["stock", "stock"], edgeIds: ["arrow", "arrow"] }));
    expect(posted).toContainEqual(expect.objectContaining({ type: "node_selection", nodeIds: ["stock"], edgeIds: ["arrow"] }));

    const channel = RecordingChannel.instances[0];
    act(() => channel.emit({ type: "presence_join", senderId: "teammate", member: { id: "teammate", label: "Alex", color: "#2488C6", avatar: "person" } }));
    act(() => channel.emit({ type: "node_selection", senderId: "teammate", nodeIds: ["stock"], edgeIds: ["arrow"] }));
    expect(result.current.remoteSelections.teammate).toMatchObject({ label: "Alex", color: "#2488C6", nodeIds: ["stock"], edgeIds: ["arrow"] });
    act(() => channel.emit({ type: "node_selection", senderId: "teammate", nodeIds: [], edgeIds: [] }));
    expect(result.current.remoteSelections.teammate).toBeUndefined();
  });

  it("receives live cursor and selection events from another account over the project channel", async () => {
    const handlers = new Map<string, Set<(message: unknown) => void>>();
    const publish = vi.fn(async () => {});
    realtimeHarness.client = {
      realtime: {
        isConnected: true,
        subscribe: vi.fn(async (channel: string) => ({ ok: true, channel, presence: { members: [] } })),
        unsubscribe: vi.fn(),
        disconnect: vi.fn(),
        publish,
        on: vi.fn((event: string, handler: (message: unknown) => void) => {
          const listeners = handlers.get(event) ?? new Set();
          listeners.add(handler);
          handlers.set(event, listeners);
        }),
        off: vi.fn((event: string, handler: (message: unknown) => void) => handlers.get(event)?.delete(handler)),
      },
    };
    const { result } = await mount();
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    const channelMeta = { meta: { channel: "realtime:studio:p1" } };
    act(() => {
      handlers.get("presence_profile")?.forEach((handler) => handler({
        ...channelMeta,
        payload: {
          senderId: "account-2",
          member: { id: "account-2", accountId: "account-2", label: "Alex", color: "#2488C6", avatar: "person" },
        },
      }));
      handlers.get("cursor_move")?.forEach((handler) => handler({ ...channelMeta, payload: { senderId: "account-2", cursor: { x: 420, y: 180 } } }));
      handlers.get("node_selection")?.forEach((handler) => handler({ ...channelMeta, payload: { senderId: "account-2", nodeIds: ["stock"], edgeIds: ["arrow"] } }));
      handlers.get("node_move_preview")?.forEach((handler) => handler({ ...channelMeta, payload: { senderId: "account-2", nodePositions: [{ nodeId: "stock", position: { x: 410, y: 230 } }] } }));
      handlers.get("edge_curve_preview")?.forEach((handler) => handler({ ...channelMeta, payload: { senderId: "account-2", edgeId: "arrow", curve: 64 } }));
    });

    expect(result.current.cursors["account-2"]).toMatchObject({ x: 420, y: 180, label: "Alex" });
    expect(result.current.remoteSelections["account-2"]).toMatchObject({ nodeIds: ["stock"], edgeIds: ["arrow"], label: "Alex" });
    expect(result.current.remoteNodePreviews["account-2"]?.nodePositions).toEqual([{ nodeId: "stock", position: { x: 410, y: 230 } }]);
    expect(result.current.remoteEdgePreviews["account-2"]).toMatchObject({ edgeId: "arrow", curve: 64 });

    act(() => result.current.updateCursor({ x: 500, y: 210 }));
    expect(publish).toHaveBeenCalledWith("studio:p1", "cursor_move", expect.objectContaining({ cursor: { x: 500, y: 210 } }));

    act(() => result.current.updateNodePositionPreview([{ nodeId: "stock", position: { x: 420, y: 240 } }]));
    expect(publish).toHaveBeenCalledWith("studio:p1", "node_move_preview", expect.objectContaining({ nodePositions: [{ nodeId: "stock", position: { x: 420, y: 240 } }] }));
    act(() => result.current.updateEdgeCurvePreview("arrow", 72));
    expect(publish).toHaveBeenCalledWith("studio:p1", "edge_curve_preview", expect.objectContaining({ edgeId: "arrow", curve: 72 }));
    act(() => result.current.updateEdgeCurvePreview(null));
    expect(publish).toHaveBeenCalledWith("studio:p1", "edge_curve_preview", expect.objectContaining({ edgeId: null }));
    act(() => result.current.moveNodes([{ nodeId: "stock", position: { x: 2640, y: 1716 } }]));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); await Promise.resolve(); });
    expect(publish).toHaveBeenCalledWith("studio:p1", "project_changed", expect.objectContaining({ revision: 8 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(publish).toHaveBeenCalledWith("studio:p1", "cursor_move", expect.objectContaining({ cursor: { x: 500, y: 210 } }));
    expect(result.current.cursors["account-2"]).toBeDefined();
    await act(async () => { await vi.advanceTimersByTimeAsync(80000); });
    expect(result.current.cursors["account-2"]).toBeUndefined();
  });

  it("sends the latest cursor after the project subscription becomes ready", async () => {
    let resolveSubscribe!: (response: { ok: true; channel: string; presence: { members: never[] } }) => void;
    const publish = vi.fn(async () => {});
    realtimeHarness.client = {
      realtime: {
        isConnected: true,
        subscribe: vi.fn((channel: string) => new Promise(resolve => {
          resolveSubscribe = response => resolve({ ...response, channel });
        })),
        unsubscribe: vi.fn(),
        disconnect: vi.fn(),
        publish,
        on: vi.fn(),
        off: vi.fn(),
      },
    };
    const { result } = await mount();
    act(() => result.current.updateCursor({ x: 240, y: 360 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(publish).not.toHaveBeenCalled();

    await act(async () => {
      resolveSubscribe({ ok: true, channel: "studio:p1", presence: { members: [] } });
      await Promise.resolve();
    });
    expect(publish).toHaveBeenCalledWith("studio:p1", "cursor_move", expect.objectContaining({ cursor: { x: 240, y: 360 } }));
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
  it("reconciles buffered local revisions before estimation so an unchanged fresh fit can be applied", async () => {
    const parameter = { ...rate, equation: "2" };
    const level = { ...stock, initialValue: 10 };
    const original = project({ nodes: [level, parameter] });
    const saved = project({ revision: 8, nodes: [level, { ...parameter, equation: "2.2" }] });
    cloud.loadCloudProject.mockResolvedValue(saved);
    const { result } = await mount(original);
    act(() => {
      result.current.updateNode("rate", { equation: "2.1" });
      result.current.updateNode("rate", { equation: "2.2" });
    });
    expect(result.current.revision).toBe(9);
    let confirmed: CloudProject | null = null;
    await act(async () => { confirmed = await result.current.flushCloud(); });
    expect(sentOperations()).toHaveLength(1);
    expect(confirmed!.revision).toBe(8);
    const settings = { initialTime: 0, finalTime: 2, timeStep: 1, savePer: 1, timeUnit: "month" };
    const input: EstimationInput = { snapshot: { nodes: confirmed!.nodes, edges: confirmed!.edges, revision: confirmed!.revision, settings }, setup: {
      fitTarget: "linear-trend-v1", options: {}, parameters: [{ id: "rate", start: 2.2, min: 0, max: 10 }],
      series: [{ id: "observed", targetId: "rate", measurement: "point", units: "", weight: "1", scale: "", rows: [{ time: "1", end: "", value: "4" }, { time: "2", end: "", value: "4" }] }],
    } };
    const fit = runEstimation(input);
    expect(fit.status).toBe("converged");
    expect(isEstimationStale(fit, { nodes: result.current.nodes, edges: result.current.edges, revision: result.current.revision, settings }, input.setup)).toBe(false);
    expect(result.current.revision).toBe(confirmed!.revision);
    await act(async () => { await result.current.applyEstimatedParameters({ rate: fit.parameters[0].estimated }, fit.snapshot.revision, settings); });
    expect(cloud.cloudRpc.mock.calls.find(([name]) => name === "studio_apply_parameter_estimates")?.[1]).toMatchObject({ operation: { baseRevision: 8, kind: "estimate_parameters" } });
    expect(Number(result.current.nodes.find(node => node.id === "rate")?.equation)).toBeCloseTo(4, 4);
  });
  it("does not overwrite an edit made while confirming a run's cloud snapshot", async () => {
    const parameter = { ...rate, equation: "2" }, original = project({ nodes: [stock, parameter] });
    const { result } = await mount(original);
    let finish!: (value: CloudProject) => void;
    cloud.loadCloudProject.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    let flushed!: Promise<CloudProject | null>;
    await act(async () => { flushed = result.current.flushCloud(); await Promise.resolve(); });
    act(() => result.current.updateNode("rate", { equation: "2.1" }));
    await act(async () => { finish(original); await flushed; });
    expect(result.current.nodes.find(node => node.id === "rate")?.equation).toBe("2.1");
    expect(result.current.revision).toBe(8);
    expect(result.current.saveState).toBe("saving");
  });
});
