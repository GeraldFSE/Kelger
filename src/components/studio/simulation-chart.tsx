"use client";

import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { TimeSeriesChart } from "@/components/studio/time-series-chart";
import type { ChartVariable } from "@/lib/chart-variables";
import { buildStockChartLines } from "@/lib/simulation-chart-lines";
import { createSimulationGraphSvg, simulationGraphVariables, type SimulationGraph } from "@/lib/simulation-graph-export";
import { downloadFile } from "@/lib/download-file";
import type { SimulationResult } from "@/lib/simulation";

export { buildStockChartLines } from "@/lib/simulation-chart-lines";
type Run = SimulationResult & { variantLabel: string; runId?: string };

export function SimulationChart({ runs, playbackTime, variables, exportGraph }: {
  runs: Run[]; playbackTime: number; variables?: ChartVariable[]; exportGraph?: SimulationGraph | null;
}) {
  const source = buildStockChartLines(runs, variables);
  const times = runs.flatMap(run => run.points.map(point => point.time));
  const domain = times.reduce<[number, number]>(([low, high], time) => [Math.min(low, time), Math.max(high, time)], [Infinity, -Infinity]);
  const lines = source.map(line => ({ key: line.key, label: line.series.label, detail: runs.length > 1 ? line.run.variantLabel : undefined,
    ariaLabel: `${line.series.label} — ${line.run.variantLabel}`, color: line.color, dash: line.dash, units: line.series.units,
    points: line.run.points.map((point, index) => ({ time: point.time, value: line.series.values[index] })),
  }));
  const selection = variables?.map(variable => variable.id) ?? null;
  return <>
    <TimeSeriesChart lines={lines} timeDomain={times.length ? domain : [0, 1]} timeUnit={runs[0]?.settings.timeUnit} playbackTime={playbackTime}
      label={variables ? `${[...new Set(source.map(line => line.series.label))].join(", ") || "No variables"} over time` : "Stock levels over time"} />
    {exportGraph === undefined ? null : <div className="estimation-actions"><Button type="button" size="sm" variant="secondary"
      disabled={!exportGraph || !simulationGraphVariables(exportGraph, selection).length} onClick={() => {
        if (!exportGraph) return;
        try { downloadFile("simulation-run.svg", createSimulationGraphSvg(exportGraph, selection), "image/svg+xml"); }
        catch (error) { toast.error(error instanceof Error ? error.message : "Could not save the simulation graph."); }
      }}>Save graph (SVG)</Button></div>}
  </>;
}
