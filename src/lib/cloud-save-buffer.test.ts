import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { combineCloudOperations, createCloudSaveBuffer } from "./cloud-save-buffer";

const move = (revision: number, x = revision) => ({ id: `op-${revision}`, kind: "move_nodes", baseRevision: revision - 1, revision, nodePositions: [{ nodeId: "a", position: { x, y: 0 } }] });

describe("cloud save buffer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  function setup(send = vi.fn<(operation: ReturnType<typeof move>) => Promise<void>>().mockResolvedValue(undefined)) {
    const onPending = vi.fn();
    const onError = vi.fn();
    return { send, onPending, onError, queue: createCloudSaveBuffer({ send, onPending, onError }) };
  }
  it("combines five moves into one final position after a quarter second of quiet", async () => {
    const { queue, send, onPending } = setup();
    for (let i = 1; i <= 5; i++) { queue.enqueue(move(i)); await vi.advanceTimersByTimeAsync(100); }
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(250);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ id: "op-1", revision: 5, baseRevision: 0, nodePositions: [{ nodeId: "a", position: { x: 5, y: 0 } }] });
    expect(onPending).toHaveBeenLastCalledWith(false);
  });
  it("starts a save by 750 ms even during continuous edits", async () => {
    const { queue, send } = setup();
    for (let i = 1; i <= 5; i++) { queue.enqueue(move(i)); await vi.advanceTimersByTimeAsync(200); }
    expect(send).toHaveBeenCalledTimes(1);
    expect(queue.pending()).toBe(true);
    await vi.advanceTimersByTimeAsync(250);
    expect(send).toHaveBeenCalledTimes(2);
    expect(queue.pending()).toBe(false);
  });
  it("flushes before structural operations and never merges across them", async () => {
    const { queue, send } = setup();
    queue.enqueue(move(1));
    queue.enqueue({ ...move(2), kind: "add_node" });
    queue.enqueue({ ...move(3), kind: "add_edge" });
    queue.enqueue(move(4));
    queue.enqueue({ ...move(5), kind: "delete_nodes" });
    await queue.whenIdle();
    expect(send.mock.calls.map(([operation]) => operation.kind)).toEqual(["move_nodes", "add_node", "add_edge", "move_nodes", "delete_nodes"]);
  });
  it("never mutates an in-flight operation and waits for queued writes", async () => {
    let release!: () => void;
    const send = vi.fn<(operation: ReturnType<typeof move>) => Promise<void>>()
      .mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }))
      .mockResolvedValue(undefined);
    const { queue } = setup(send);
    queue.enqueue(move(1));
    void queue.flush();
    await vi.advanceTimersByTimeAsync(0);
    queue.enqueue(move(2));
    const idle = vi.fn();
    const flushed = queue.flush().then(idle);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].nodePositions[0].position.x).toBe(1);
    expect(idle).not.toHaveBeenCalled();
    release();
    await flushed;
    expect(send).toHaveBeenCalledTimes(2);
    expect(idle).toHaveBeenCalledOnce();
  });
  it("stops after a failure without sending dependent operations", async () => {
    const send = vi.fn<(operation: ReturnType<typeof move>) => Promise<void>>().mockRejectedValue(new Error("offline"));
    const { queue, onError } = setup(send);
    queue.enqueue({ ...move(1), kind: "add_node" });
    queue.enqueue({ ...move(2), kind: "add_edge" });
    await queue.whenIdle();
    expect(send).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
    expect(queue.pending()).toBe(false);
    queue.enqueue(move(3));
    await vi.advanceTimersByTimeAsync(6000);
    expect(send).toHaveBeenCalledOnce();
  });
  it("preserves grouped positions and explicit property clears", () => {
    const grouped = combineCloudOperations({ ...move(1), nodePositions: [...move(1).nodePositions, { nodeId: "b", position: { x: 7, y: 9 } }] }, move(2));
    expect(grouped?.nodePositions).toEqual([{ nodeId: "a", position: { x: 2, y: 0 } }, { nodeId: "b", position: { x: 7, y: 9 } }]);
    const first = { ...move(1), kind: "update_edge", edgeId: "edge", edgePatch: { curve: 100, label: "rate" } };
    const last = { ...move(2), kind: "update_edge", edgeId: "edge", edgePatch: { curve: undefined } };
    expect(combineCloudOperations<typeof first | typeof last>(first, last)?.edgePatch).toEqual({ curve: undefined, label: "rate" });
    expect(combineCloudOperations<typeof first | typeof last>(first, { ...last, edgeId: "other" })).toBeNull();
  });
});
