import { afterEach, expect, it, vi } from "vitest";
import { startEstimationTask } from "./estimation-client";
import type { EstimationRequest } from "./estimation-worker";

afterEach(() => vi.unstubAllGlobals());
it("terminates cancelled workers and ignores late or mismatched messages", () => {
  let worker!: Transport;
  class Transport {
    onmessage?: (event: { data: unknown }) => void;
    onerror?: () => void;
    terminate = vi.fn(); postMessage = vi.fn();
    constructor() { worker = this; }
  }
  vi.stubGlobal("Worker", Transport);
  const receive = vi.fn();
  const request = { id: "current", preview: true, input: {} } as EstimationRequest;
  const cancel = startEstimationTask(request, receive);
  expect(worker.postMessage).toHaveBeenCalledWith(request);
  worker.onmessage?.({ data: { id: "old", type: "complete" } });
  expect(receive).not.toHaveBeenCalled();
  cancel();
  worker.onmessage?.({ data: { id: "current", type: "complete" } });
  expect(receive).not.toHaveBeenCalled(); expect(worker.terminate).toHaveBeenCalled();
});
