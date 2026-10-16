import { beforeEach, expect, it, vi } from "vitest";
import { estimationCloudDocument, loadEstimationWorkspace, saveEstimationWorkspace } from "./estimation-cloud";
import { emptyEstimation } from "./estimation-storage";
import { runEstimation, type EstimationInput } from "./estimation";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/insforge", () => ({ getInsForgeClient: () => ({ database: { rpc } }) }));
beforeEach(() => rpc.mockReset());
it("roundtrips all shared inputs and full results without sharing navigation state", async () => {
  const input: EstimationInput = { snapshot: { nodes: [
    { id: "stock", label: "Stock", kind: "stock", x: 0, y: 0, detail: "", initialValue: 0 },
    { id: "rate", label: "Rate", kind: "variable", x: 0, y: 0, detail: "", equation: "2" },
  ], edges: [], revision: 7, settings: { initialTime: 0, finalTime: 2, timeStep: 1, savePer: 1, timeUnit: "month" } }, setup: {
    fitTarget: "linear-trend-v1",
    series: [{ id: "s", targetId: "rate", measurement: "point", units: "", weight: "1", scale: "", rows: [{ time: "0.25", end: "", value: "4" }, { time: "1.75", end: "", value: "4" }] }],
    parameters: [{ id: "rate", start: 2, min: 0, max: 10 }], options: {},
  } };
  const result = runEstimation(input);
  const document = { ...emptyEstimation(), series: input.setup.series.map(series => ({ ...series, parameters: [], result, snapshot: input.snapshot })) };
  const cloud = estimationCloudDocument(document);
  expect(cloud.snapshot).toBeUndefined(); expect(cloud.result).toBeUndefined();
  expect(cloud.series[0].lastFit?.parameters[0].estimated).toBeCloseTo(4, 4);
  expect(cloud.series[0].lastFit?.fitTarget).toBe("linear-trend-v1");
  expect(cloud.series[0].lastFit?.seriesId).toBe("s");
  expect(cloud.options.fitTarget).toBe("linear-trend-v1");
  expect(cloud.options).not.toHaveProperty("selectedSeriesId");
  expect(cloud.series[0].result).toEqual(result);
  rpc.mockResolvedValue({ data: 2, error: null });
  expect(await saveEstimationWorkspace("p1", 1, "save-1", document)).toBe(2);
  expect(rpc).toHaveBeenCalledWith("studio_save_estimation_workspace_v3", { target_project: "p1", expected_revision: 1, save_id: "save-1", document: cloud });
  rpc.mockResolvedValue({ data: { revision: 2, document: cloud }, error: null });
  expect((await loadEstimationWorkspace("p1"))?.document.series[0].lastFit?.fitTarget).toBe("linear-trend-v1");
  expect((await loadEstimationWorkspace("p1"))?.document.series[0].result).toEqual(result);
});
it("restores the typed cloud document and propagates load/save failures", async () => {
  rpc.mockResolvedValueOnce({ data: { revision: 1, document: estimationCloudDocument(emptyEstimation()) }, error: null });
  expect(await loadEstimationWorkspace("p1")).toEqual({ revision: 1, document: emptyEstimation() });
  rpc.mockResolvedValueOnce({ data: null, error: null }); expect(await loadEstimationWorkspace("p1")).toBeNull();
  rpc.mockResolvedValueOnce({ data: null, error: { message: "Project unavailable" } });
  await expect(loadEstimationWorkspace("p1")).rejects.toThrow("Project unavailable");
  rpc.mockResolvedValueOnce({ data: null, error: { message: "ESTIMATION_REVISION_CONFLICT" } });
  await expect(saveEstimationWorkspace("p1", 0, "save-1", emptyEstimation())).rejects.toThrow("ESTIMATION_REVISION_CONFLICT");
});
