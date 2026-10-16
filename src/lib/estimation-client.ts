import { handleEstimationRequest, type EstimationMessage, type EstimationRequest } from "@/lib/estimation-worker";

/** A new worker per run makes cancellation immediate; IDs also reject late results. */
export function startEstimationTask(request: EstimationRequest, receive: (message: EstimationMessage) => void) {
  let active = true;
  if (typeof Worker !== "undefined") {
    const worker = new Worker(new URL("./estimation.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<EstimationMessage>) => {
      if (!active || event.data.id !== request.id) return;
      receive(event.data);
      if (event.data.type !== "progress") { active = false; worker.terminate(); }
    };
    worker.onerror = () => { if (active) receive({ id: request.id, type: "error", message: "The estimation worker failed. Try a smaller model or evaluation limit." }); active = false; worker.terminate(); };
    worker.postMessage(request);
    return () => { active = false; worker.terminate(); };
  }
  // Test/non-worker environments still exercise the actual simulation pipeline.
  const timer = setTimeout(() => { if (active) handleEstimationRequest(request, m => { if (active) receive(m); }); }, 0);
  return () => { active = false; clearTimeout(timer); };
}
