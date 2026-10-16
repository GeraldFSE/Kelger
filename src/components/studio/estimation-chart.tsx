"use client";

import type { SeriesComparison } from "@/lib/estimation";
import { CHART_COLORS } from "@/lib/simulation-chart-lines";
import { TimeSeriesChart, type TimeSeriesLine } from "@/components/studio/time-series-chart";

export function EstimationChart({ comparison: c, timeUnit }: { comparison: SeriesComparison; timeUnit?: string }) {
  const interval = c.measurement === "total" || c.measurement === "average";
  const points = (values: number[]) => c.times.map((time, index) => ({ time, value: values[index] }));
  const observed = c.observations.map(observation => ({ time: observation.time, end: observation.end, value: observation.value, label: "Original observation" }));
  const lines: TimeSeriesLine[] = [
    { key: "initial", label: "Model (initial)", color: CHART_COLORS[0], units: c.units, intervals: interval,
      points: interval ? c.observations.map(observation => ({ time: observation.time, end: observation.end, value: observation.baseline })) : points(c.baseline) },
    { key: "observed", label: "Observed", color: CHART_COLORS[1], units: c.units, showLine: !!c.trend,
      points: c.trend ? c.trend.times.map((time, index) => ({ time, value: c.trend!.values[index], label: "Observed regression" })) : observed, markers: observed },
    ...(c.fitted ? [{ key: "estimated", label: "Model (estimated)", color: CHART_COLORS[2], units: c.units, intervals: interval,
      points: interval ? c.observations.filter(observation => observation.fitted !== undefined).map(observation => ({ time: observation.time, end: observation.end, value: observation.fitted! })) : points(c.fitted) }] : []),
  ];
  return <figure className="estimation-chart">
    <figcaption><strong>{c.target.label}</strong><span>{c.units || "Units unspecified"}{interval ? ` · ${c.measurement === "total" ? "Interval totals" : "Interval averages"}` : ""}</span></figcaption>
    <TimeSeriesChart key={c.id} lines={lines} timeDomain={[c.times[0], c.times.at(-1)!]} timeUnit={timeUnit}
      label={`${c.target.label}: ${c.trend ? "model (initial), observed regression and model (estimated)" : `observed data, baseline${c.fitted ? " and fitted model" : ""}`}`} />
  </figure>;
}
