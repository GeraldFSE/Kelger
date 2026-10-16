import { estimationLastFit, serializeEstimationSetup, type EstimationDocument } from "@/lib/estimation-storage";

export function estimationCloudDocument(doc: EstimationDocument) {
  const setup = JSON.parse(serializeEstimationSetup(doc));
  delete setup.options.selectedSeriesId;
  return { ...setup, series: setup.series.map((series: { id: string }) => {
    const saved = doc.series.find(item => item.id === series.id);
    return { ...series, result: saved?.result ?? null, lastFit: estimationLastFit(saved) ?? null };
  }), legacyLastFit: doc.legacyLastFit ?? null, legacyParameters: doc.legacyParameters ?? [] };
}
