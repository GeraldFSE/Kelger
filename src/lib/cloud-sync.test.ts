import { expect, it, vi } from "vitest";
import { saveCloudOperation } from "./cloud-sync";

const operation = { id: "op-b", kind: "add_node", baseRevision: 0, revision: 1, node: { id: "b" } };
it("rebases a second device's edit after a concurrent save without changing its ID", async () => {
  let revision = 1; // device A already saved
  const ids = new Set(["a"]);
  const send = vi.fn(async (op: typeof operation) => {
    if (op.baseRevision !== revision) throw new Error("REVISION_CONFLICT");
    ids.add(op.node.id);
    return ++revision;
  });
  expect(await saveCloudOperation(operation, 0, send, async () => revision, async () => {})).toEqual({ revision: 2, reconcile: true });
  expect([...ids]).toEqual(["a", "b"]);
  expect(send.mock.calls.map(([op]) => op.id)).toEqual(["op-b", "op-b"]);
  expect(operation.baseRevision).toBe(0);
});
it("uses the acknowledged revision for the next queued edit", async () => {
  const send = vi.fn(async () => 4);
  await saveCloudOperation(operation, 3, send, vi.fn(), async () => {});
  expect(send).toHaveBeenCalledWith({ ...operation, baseRevision: 3, revision: 4 });
});
it("never rebases whole-model replacement over someone else's edits", async () => {
  const send = vi.fn().mockRejectedValue(new Error("REVISION_CONFLICT"));
  const read = vi.fn();
  await expect(saveCloudOperation({ ...operation, kind: "import_snapshot" }, 3, send, read)).rejects.toThrow("REVISION_CONFLICT");
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0].baseRevision).toBe(0);
  expect(read).not.toHaveBeenCalled();
});
it("bounds contention retries and leaves authorization/network failures visible", async () => {
  for (const message of ["REVISION_CONFLICT", "Forbidden", "Network error"]) {
    const send = vi.fn().mockRejectedValue(new Error(message));
    await expect(saveCloudOperation(operation, 0, send, async () => 2, async () => {})).rejects.toThrow(message);
    expect(send).toHaveBeenCalledTimes(message === "REVISION_CONFLICT" ? 4 : 1);
  }
});

it("never rebases fitted parameters onto a model that was not fitted", async () => {
  const send = vi.fn().mockRejectedValue(new Error("REVISION_CONFLICT"));
  const read = vi.fn();
  await expect(saveCloudOperation({ ...operation, kind: "estimate_parameters" }, 3, send, read)).rejects.toThrow("REVISION_CONFLICT");
  expect(send).toHaveBeenCalledTimes(1); expect(read).not.toHaveBeenCalled();
  expect(send.mock.calls[0][0].baseRevision).toBe(0);
});

it("converges two concurrent writers in each of five independent project groups", async () => {
  const groups = Array.from({ length: 5 }, (_, index) => {
    let revision = 0;
    let queue = Promise.resolve();
    const accepted = new Set<string>();
    const send = (op: typeof operation) => {
      const result = queue.then(() => {
        if (op.baseRevision !== revision) throw new Error("REVISION_CONFLICT");
        accepted.add(op.node.id);
        return ++revision;
      });
      queue = result.then(() => undefined, () => undefined);
      return result;
    };
    const readRevision = async () => {
      await queue;
      return revision;
    };
    const writers = ["a", "b"].map((writer) => {
      const next = { ...operation, id: `group-${index}-${writer}`, node: { id: `node-${index}-${writer}` } };
      return saveCloudOperation(next, 0, send, readRevision, async () => {});
    });
    return { writers, get revision() { return revision; }, accepted };
  });

  await Promise.all(groups.flatMap((group) => group.writers));
  expect(groups.map((group) => group.revision)).toEqual([2, 2, 2, 2, 2]);
  expect(groups.every((group, index) => group.accepted.size === 2
    && group.accepted.has(`node-${index}-a`)
    && group.accepted.has(`node-${index}-b`))).toBe(true);
});
