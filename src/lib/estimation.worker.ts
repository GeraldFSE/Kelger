import { handleEstimationRequest, type EstimationRequest } from "@/lib/estimation-worker";

self.onmessage = (event: MessageEvent<EstimationRequest>) => handleEstimationRequest(event.data, message => self.postMessage(message));
