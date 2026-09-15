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
