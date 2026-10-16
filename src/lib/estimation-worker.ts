import { runEstimation, type EstimationInput, type EstimationResult } from "@/lib/estimation";
import type { PowellResult } from "@/lib/powell";

export type EstimationRequest = { id: string; input: EstimationInput; preview: boolean };
export type EstimationMessage = { id: string } & ({ type: "progress"; progress: PowellResult } | { type: "complete"; result: EstimationResult } | { type: "error"; message: string });

/** Also exercised directly by integration tests, using the actual simulator and optimiser. */
export function handleEstimationRequest(request: EstimationRequest, send: (message: EstimationMessage) => void) {
  try {
    const result = runEstimation(request.input, request.preview, progress => send({ id: request.id, type: "progress", progress }));
    send({ id: request.id, type: "complete", result });
  } catch (error) { send({ id: request.id, type: "error", message: error instanceof Error ? error.message : "Estimation failed." }); }
}
