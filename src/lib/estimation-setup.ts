import type { EstimationSetup } from "@/lib/estimation";
import type { EstimationDocument } from "@/lib/estimation-storage";
import { REGRESSION_FIT_TARGET } from "@/lib/estimation-regression";
import { observationData } from "@/lib/estimation-storage";

export function selectedEstimationSeries(doc: EstimationDocument) {
  return doc.series.find(series => series.id === doc.options.selectedSeriesId) ?? doc.series[0];
}

/** Stored series form a library; only the selected series participates in each fit. */
export function estimationSetupForSelection(doc: EstimationDocument): EstimationSetup {
  const selected = selectedEstimationSeries(doc);
  return {
    fitTarget: REGRESSION_FIT_TARGET,
    series: selected ? [{ ...observationData(selected), weight: "1", scale: "" }] : [],
    parameters: (selected?.parameters ?? []).map(parameter => ({ id: parameter.id, start: Number(parameter.start), min: Number(parameter.min), max: Number(parameter.max) })),
    options: { maxEvaluations: Number(doc.options.maxEvaluations), parameterTolerance: Number(doc.options.parameterTolerance), errorTolerance: Number(doc.options.errorTolerance) },
  };
}
