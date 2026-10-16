// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emptyEstimation, parseEstimationDocument, readEstimation, writeEstimation, type EstimationDocument } from "@/lib/estimation-storage";
import { estimationCloudDocument } from "./estimation-shared-document";
import { runEstimation } from "./estimation";
import { useEstimationWorkspace } from "./use-estimation-workspace";

const cloud = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn(), watch: vi.fn<(project: string, changed: () => void) => () => void>(() => () => {}) }));
vi.mock("@/lib/estimation-cloud", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/estimation-cloud")>(), loadEstimationWorkspace: cloud.load, saveEstimationWorkspace: cloud.save, watchEstimationWorkspace: cloud.watch }));
beforeEach(() => { cloud.watch.mockReset().mockImplementation(() => () => {}); cloud.load.mockReset().mockResolvedValue(null); cloud.save.mockReset().mockImplementation(async (_project, revision) => revision + 1); });
afterEach(cleanup);
const draft = (): EstimationDocument => ({ ...emptyEstimation(), series: [{ id: "s", targetId: "stock", measurement: "point", units: "people", weight: "1", scale: "", rows: [{ time: "1.125", end: "", value: "4.5" }], parameters: [{ id: "rate", start: "2", min: "0", max: "10" }], lastFit: { seriesId: "s", parameters: [{ id: "rate", label: "Rate", original: 2, start: 2, min: 0, max: 10, estimated: 4 }], status: "converged", occurredAt: "2026-10-16T13:00:00Z", modelRevision: 7 } }] });

it("migrates an existing device draft to cloud storage and keeps its fitted values", async () => {
  const account = crypto.randomUUID(), project = crypto.randomUUID();
  await writeEstimation(account, project, draft());
  const view = renderHook(() => useEstimationWorkspace(account, project));
  await waitFor(() => expect(view.result.current.storage).toBe("Saved to cloud"));
  expect(cloud.save.mock.calls[0][3]).toMatchObject(draft());
  expect((await readEstimation(account, project))?.cloud).toMatchObject({ scope: "shared", revision: 1, pending: false });
  expect(view.result.current.doc.series[0].lastFit?.parameters[0].estimated).toBe(4);
});

it("restores the cloud observations, bounds and fitted values on a fresh device", async () => {
  const account = crypto.randomUUID();
  cloud.load.mockResolvedValue({ revision: 3, document: draft() });
  const view = renderHook(() => useEstimationWorkspace(account, "project"));
  await waitFor(() => expect(view.result.current.ready).toBe(true));
  expect(view.result.current.doc.series[0].rows[0]).toEqual({ time: "1.125", end: "", value: "4.5" });
  expect(view.result.current.doc.series[0].parameters[0].max).toBe("10");
  expect(view.result.current.doc.series[0].lastFit?.parameters[0].estimated).toBe(4);
  expect(cloud.save).not.toHaveBeenCalled();
});

it("serialises edits made during an in-flight save using the confirmed cloud revision", async () => {
  const account = crypto.randomUUID();
  let finish!: (revision: number) => void;
  cloud.save.mockImplementationOnce(() => new Promise<number>(resolve => { finish = resolve; }));
  const view = renderHook(() => useEstimationWorkspace(account, "project"));
  await waitFor(() => expect(view.result.current.ready).toBe(true));
  act(() => view.result.current.setDoc(draft()));
  let flushed!: Promise<void>;
  act(() => { flushed = view.result.current.flushStorage(); });
  await waitFor(() => expect(cloud.save).toHaveBeenCalledTimes(1));
  act(() => view.result.current.setDoc(current => ({ ...current, series: current.series.map(series => ({ ...series, parameters: [{ ...series.parameters[0], max: "20" }] })) })));
  await act(async () => { finish(1); await flushed; });
  expect(cloud.save).toHaveBeenCalledTimes(2);
  expect(cloud.save.mock.calls[1][1]).toBe(1);
  expect(cloud.save.mock.calls[1][3].series[0].parameters[0].max).toBe("20");
  expect(view.result.current.storage).toBe("Saved to cloud");
});

it("keeps failed saves locally and reuses the same idempotency key on retry", async () => {
  const account = crypto.randomUUID(), project = crypto.randomUUID();
  cloud.save.mockRejectedValueOnce(new Error("Network unavailable"));
  const view = renderHook(() => useEstimationWorkspace(account, project));
  await waitFor(() => expect(view.result.current.ready).toBe(true));
  act(() => view.result.current.setDoc(draft()));
  await act(() => view.result.current.flushStorage());
  expect(view.result.current.storageError).toBe("Network unavailable");
  expect((await readEstimation(account, project))?.cloud?.pending).toBe(true);
  act(() => view.result.current.retryStorage());
  await waitFor(() => expect(view.result.current.storage).toBe("Saved to cloud"));
  expect(cloud.save.mock.calls[1][2]).toBe(cloud.save.mock.calls[0][2]);
  expect(view.result.current.doc.series[0].rows[0].value).toBe("4.5");
});

it("never writes an empty setup over cloud data when loading fails", async () => {
  const account = crypto.randomUUID(), project = crypto.randomUUID();
  await writeEstimation(account, project, draft());
  cloud.load.mockRejectedValue(new Error("Cloud unavailable"));
  const view = renderHook(() => useEstimationWorkspace(account, project));
  await waitFor(() => expect(view.result.current.ready).toBe(true));
  expect(view.result.current.doc.series).toHaveLength(1);
  act(() => view.result.current.setDoc(current => ({ ...current, options: { ...current.options, maxEvaluations: "500" } })));
  await act(() => view.result.current.flushStorage());
  expect(cloud.save).not.toHaveBeenCalled();
  expect(view.result.current.storageError).toBe("Cloud unavailable");
});

it("recognises a save that reached the database before a previous session lost its response", async () => {
  const account = crypto.randomUUID(), project = crypto.randomUUID();
  await writeEstimation(account, project, { ...draft(), cloud: { scope: "shared", revision: 0, pending: true } });
  cloud.load.mockResolvedValue({ revision: 1, document: draft() });
  const view = renderHook(() => useEstimationWorkspace(account, project));
  await waitFor(() => expect(view.result.current.storage).toBe("Saved to cloud"));
  expect(view.result.current.storageError).toBe("");
  expect(cloud.save).not.toHaveBeenCalled();
});

it("preserves unsaved local work on a version conflict until an explicit cloud reload", async () => {
  const account = crypto.randomUUID(), project = crypto.randomUUID();
  await writeEstimation(account, project, { ...draft(), cloud: { scope: "shared", revision: 1, pending: true } });
  const remote = draft(); remote.series[0].rows[0].value = "8";
  cloud.load.mockResolvedValue({ revision: 2, document: remote });
  const view = renderHook(() => useEstimationWorkspace(account, project));
  await waitFor(() => expect(view.result.current.ready).toBe(true));
  expect(view.result.current.storageError).toContain("ESTIMATION_REVISION_CONFLICT");
  expect(view.result.current.doc.series[0].rows[0].value).toBe("4.5");
  expect(cloud.save).not.toHaveBeenCalled();
  await act(async () => { await view.result.current.reloadStorage(); });
  expect(view.result.current.doc.series[0].rows[0].value).toBe("8");
  expect(view.result.current.storage).toBe("Saved to cloud");
});

function sharedServer() {
  let revision = 1, document = draft();
  const listeners = new Set<() => void>();
  cloud.watch.mockImplementation((_project, changed) => { listeners.add(changed); return () => { listeners.delete(changed); }; });
  cloud.load.mockImplementation(async () => ({ revision, document: parseEstimationDocument(estimationCloudDocument(document), true) }));
  cloud.save.mockImplementation(async (_project, expected: number, _id, next: EstimationDocument) => {
    if (expected !== revision) throw new Error("ESTIMATION_REVISION_CONFLICT");
    document = parseEstimationDocument(estimationCloudDocument(next), true); revision++;
    for (const changed of listeners) changed();
    return revision;
  });
  return { notify: () => { for (const changed of listeners) changed(); }, listeners };
}
it("syncs observations, parameter settings, full graphs and removal across two editor sessions", async () => {
  const server = sharedServer(), project = crypto.randomUUID();
  const accountA = crypto.randomUUID(), accountB = crypto.randomUUID();
  const first = renderHook(() => useEstimationWorkspace(accountA, project));
  const second = renderHook(() => useEstimationWorkspace(accountB, project));
  await waitFor(() => expect(first.result.current.ready && second.result.current.ready).toBe(true));
  act(() => first.result.current.setDoc(current => ({ ...current, series: current.series.map(s => ({ ...s, rows: [{ time: "0", end: "", value: "4" }, { time: "2", end: "", value: "4" }] })), options: { ...current.options, maxEvaluations: "700" } })));
  await act(() => first.result.current.flushStorage());
  await waitFor(() => expect(second.result.current.doc.series[0].rows).toHaveLength(2));
  expect(second.result.current.doc.options.maxEvaluations).toBe("700");
  act(() => second.result.current.setDoc(current => ({ ...current, series: current.series.map(s => ({ ...s, parameters: [{ id: "rate", start: "2", min: "0", max: "20" }] })) })));
  await act(() => second.result.current.flushStorage());
  await waitFor(() => expect(first.result.current.doc.series[0].parameters[0].max).toBe("20"));
  const snapshot = { revision: 7, nodes: [{ id: "stock", label: "Stock", kind: "stock" as const, initialValue: 0, x: 0, y: 0, detail: "" }, { id: "rate", label: "Rate", kind: "variable" as const, equation: "2", x: 0, y: 0, detail: "" }], edges: [], settings: { initialTime: 0, finalTime: 2, timeStep: 1, savePer: 1, timeUnit: "month" } };
  const series = { ...first.result.current.doc.series[0], targetId: "rate", units: "" };
  const result = runEstimation({ snapshot, setup: { fitTarget: "linear-trend-v1", series: [series], parameters: [{ id: "rate", start: 2, min: 0, max: 20 }], options: {} } });
  act(() => first.result.current.setDoc(current => ({ ...current, series: [{ ...series, result, snapshot }] })));
  await act(() => first.result.current.flushStorage());
  await waitFor(() => expect(second.result.current.doc.series[0].result).toEqual(result));
  let confirmed;
  await act(async () => { confirmed = await second.result.current.confirmStorage(); });
  expect(confirmed).toMatchObject({ revision: 4, document: { series: [{ result }] } });
  const writes = cloud.save.mock.calls.length;
  act(() => second.result.current.setDoc(current => ({ ...current, options: { ...current.options, selectedSeriesId: "s" } })));
  await act(() => second.result.current.flushStorage());
  expect(cloud.save.mock.calls).toHaveLength(writes);
  act(() => first.result.current.setDoc(current => ({ ...current, series: [] })));
  await act(() => first.result.current.flushStorage());
  await waitFor(() => expect(second.result.current.doc.series).toEqual([]));
  first.unmount(); second.unmount(); expect(server.listeners.size).toBe(0);
});
it("rebases concurrent independent edits and preserves conflicting local input until shared reload", async () => {
  sharedServer(); const project = crypto.randomUUID(), accountA = crypto.randomUUID(), accountB = crypto.randomUUID();
  const first = renderHook(() => useEstimationWorkspace(accountA, project));
  const second = renderHook(() => useEstimationWorkspace(accountB, project));
  await waitFor(() => expect(first.result.current.ready && second.result.current.ready).toBe(true));
  act(() => {
    first.result.current.setDoc(current => ({ ...current, options: { ...current.options, maxEvaluations: "600" } }));
    second.result.current.setDoc(current => ({ ...current, series: current.series.map(s => ({ ...s, parameters: [{ ...s.parameters[0], max: "30" }] })) }));
  });
  await act(async () => { await Promise.all([first.result.current.flushStorage(), second.result.current.flushStorage()]); });
  await waitFor(() => expect(first.result.current.doc.series[0].parameters[0].max).toBe("30"));
  expect(second.result.current.doc.options.maxEvaluations).toBe("600");
  act(() => {
    first.result.current.setDoc(current => ({ ...current, options: { ...current.options, maxEvaluations: "800" } }));
    second.result.current.setDoc(current => ({ ...current, options: { ...current.options, maxEvaluations: "900" } }));
  });
  await act(() => first.result.current.flushStorage());
  await waitFor(() => expect(second.result.current.storageError).toContain("REVISION_CONFLICT"));
  expect(second.result.current.doc.options.maxEvaluations).toBe("900");
  await act(() => second.result.current.reloadStorage());
  expect(second.result.current.doc.options.maxEvaluations).toBe("800");
});
