"use client";

import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { chartValues, type ChartVariable } from "@/lib/chart-variables";
import type { SimulationResult } from "@/lib/simulation";

type Run = SimulationResult & { variantLabel: string; runId?: string };
const COLORS = ["#2563eb", "#d97706", "#059669", "#9333ea", "#dc2626", "#0891b2", "#be185d", "#64748b"];
const DASHES = [undefined, "8 4", "2 4", "10 3 2 3"];
const W = 640, H = 260, LEFT = 72, RIGHT = 16, TOP = 16, BOTTOM = 34;
const PW = W - LEFT - RIGHT, PH = H - TOP - BOTTOM;
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

type ChartSeries = { id: string; label: string; units?: string; values: number[] };

/**
 * One line per chosen variable per run. Without a choice the graph shows every stock, as it always has;
 * with one (`variables`) it shows exactly those diagram variables, in that order. A variable keeps its
 * colour across runs; runs differ by dash.
 */
export function buildStockChartLines(runs: Run[], variables?: ChartVariable[]) {
  const chosen = variables ?? [...new Map(runs.flatMap((run) => run.series.filter((s) => s.kind === "stock")).map((s) => [s.id, { id: s.id, label: s.label, kind: "stock" as const, units: s.units }])).values()];
  return runs.flatMap((run, runIndex) => chosen.flatMap((variable, variableIndex) => {
    const values = chartValues(run, variable);
    if (!values) return [];
    const series: ChartSeries = { id: variable.id, label: variable.label, ...(variable.units ? { units: variable.units } : {}), values };
    return [{ series, run, key: `${run.runId ?? runIndex}:${variable.id}`, color: COLORS[variableIndex % COLORS.length], dash: DASHES[runIndex % DASHES.length] }];
  }));
}

export function SimulationChart({ runs, playbackTime, variables }: { runs: Run[]; playbackTime: number; variables?: ChartVariable[] }) {
  const clipId = useId();
  const [view, setView] = useState({ start: 0, span: 1 });
  const [hidden, setHidden] = useState<string[]>([]);
  const [hover, setHover] = useState<{ key: string; index: number } | null>(null);
  const drag = useRef<{ x: number; start: number } | null>(null);
  const lines = buildStockChartLines(runs, variables);
  const visible = lines.filter((line) => !hidden.includes(line.key));
  const times = runs.flatMap((run) => run.points.map((p) => p.time));
  const start = Math.min(...times), end = Math.max(...times), duration = Math.max(end - start, 1);
  const low = start + view.start * duration, high = low + view.span * duration;
  const values = visible.flatMap(({ series, run }) => series.values.filter((_, i) => run.points[i]?.time <= playbackTime));
  const min = values.reduce((lowest, value) => Math.min(lowest, value), 0), max = values.reduce((highest, value) => Math.max(highest, value), 1), range = Math.max(1, max - min);
  const x = (time: number) => LEFT + (time - low) / (high - low) * PW;
  const y = (value: number) => TOP + PH - (value - min) / range * PH;
  const hoveredLine = visible.find((line) => line.key === hover?.key);
  const hoveredPoint = hoveredLine && hover ? hoveredLine.run.points[hover.index] : undefined;
  const hoverX = hoveredPoint ? x(hoveredPoint.time) : 0;
  const hoverY = hoveredLine && hover ? y(hoveredLine.series.values[hover.index]) : 0;
  const showTooltip = hoveredPoint && hoveredLine && hover && hoverX >= LEFT && hoverX <= W - RIGHT && hoveredPoint.time <= playbackTime;

  function zoom(factor: number) {
    setView((current) => {
      const span = Math.min(1, Math.max(.05, current.span * factor));
      return { span, start: Math.max(0, Math.min(1 - span, current.start + (current.span - span) / 2)) };
    });
    setHover(null);
  }
  function pan(direction: number) {
    setView((current) => ({ ...current, start: Math.max(0, Math.min(1 - current.span, current.start + direction * current.span / 4)) }));
    setHover(null);
  }

  return <div className="stock-chart">
    <div className="stock-chart-controls" aria-label="Chart navigation">
      <Button type="button" size="sm" variant="secondary" onClick={() => zoom(.5)} disabled={view.span <= .05} aria-label="Zoom into chart">+</Button>
      <Button type="button" size="sm" variant="secondary" onClick={() => zoom(2)} disabled={view.span >= 1} aria-label="Zoom out of chart">−</Button>
      <Button type="button" size="sm" variant="secondary" onClick={() => pan(-1)} disabled={view.start <= 0} aria-label="Pan chart earlier">←</Button>
      <Button type="button" size="sm" variant="secondary" onClick={() => pan(1)} disabled={view.start + view.span >= 1} aria-label="Pan chart later">→</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => { setView({ start: 0, span: 1 }); setHidden([]); setHover(null); }}>Reset view</Button>
    </div>
    <p className="stock-chart-help">Zoom in, then drag to pan. Hover over the graph for point values. Click a legend item to hide or show it.</p>
    <div className="stock-chart-plot">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={variables ? `${lines.map((line) => line.series.label).filter((label, index, all) => all.indexOf(label) === index).join(", ") || "No variables"} over time` : "Stock levels over time"} style={{ width: "100%", display: "block", touchAction: "pan-y", cursor: view.span < 1 ? "grab" : "crosshair" }}
      onPointerDown={(event) => { if (event.button !== 0 || view.span === 1) return; drag.current = { x: event.clientX, start: view.start }; event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerUp={(event) => { drag.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
      onPointerCancel={() => { drag.current = null; setHover(null); }}
      onLostPointerCapture={() => { drag.current = null; }}
      onPointerLeave={() => { if (!drag.current) setHover(null); }}
      onPointerMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        if (drag.current) {
          const delta = (event.clientX - drag.current.x) / (box.width * PW / W) * view.span;
          setView({ ...view, start: Math.max(0, Math.min(1 - view.span, drag.current.start - delta)) });
          setHover(null); return;
        }
        const px = (event.clientX - box.left) / box.width * W;
        const py = (event.clientY - box.top) / box.height * H;
        if (px < LEFT || px > W - RIGHT || py < TOP || py > H - BOTTOM) { setHover(null); return; }
        let nearest: { key: string; index: number } | null = null;
        let distance = Infinity;
        visible.forEach((line) => line.run.points.forEach((point, index) => {
          const value = line.series.values[index];
          if (point.time > playbackTime || point.time < low || point.time > high || value === undefined) return;
          const d = Math.hypot(x(point.time) - px, y(value) - py);
          if (d < distance) { distance = d; nearest = { key: line.key, index }; }
        }));
        setHover(nearest);
      }}>
      <defs><clipPath id={clipId}><rect x={LEFT} y={TOP - 4} width={PW} height={PH + 8} /></clipPath></defs>
      {[0, 1, 2, 3, 4].map((i) => <g key={i}>
        <line x1={LEFT} x2={W - RIGHT} y1={TOP + PH * i / 4} y2={TOP + PH * i / 4} stroke="#e5e5e5" />
        <text x={LEFT - 8} y={TOP + PH * i / 4 + 4} textAnchor="end" fontSize="10" fill="#666">{new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(max - range * i / 4)}</text>
        <text x={LEFT + PW * i / 4} y={H - 12} textAnchor="middle" fontSize="10" fill="#666">{number.format(low + (high - low) * i / 4)}</text>
      </g>)}
      <g clipPath={`url(#${clipId})`}>
        {visible.map((line) => <path key={line.key} d={line.series.values.map((value, i) => line.run.points[i]?.time <= playbackTime ? `${i ? "L" : "M"}${x(line.run.points[i].time)},${y(value)}` : "").join(" ")} fill="none" stroke={line.color} strokeWidth="2" strokeDasharray={line.dash} vectorEffect="non-scaling-stroke" aria-label={`${line.series.label} — ${line.run.variantLabel}`} />)}
        <line x1={x(playbackTime)} x2={x(playbackTime)} y1={TOP} y2={TOP + PH} stroke="#999" strokeDasharray="3 4" />
        {hoveredLine && hoveredPoint && hover ? <circle cx={x(hoveredPoint.time)} cy={y(hoveredLine.series.values[hover.index])} r="4" fill={hoveredLine.color} stroke="#fff" strokeWidth="2" /> : null}
      </g>
    </svg>
    {showTooltip ? <div className="stock-chart-point-tooltip" role="status" style={{
      left: `${hoverX / W * 100}%`, top: `${hoverY / H * 100}%`,
      transform: `translate(${hoverX > W / 2 ? "calc(-100% - 12px)" : "12px"}, ${hoverY > H / 2 ? "calc(-100% - 12px)" : "12px"})`,
    }}>
      <strong>{hoveredLine.series.label}</strong>
      {runs.length > 1 ? <span>{hoveredLine.run.variantLabel}</span> : null}
      <span>Time: {number.format(hoveredPoint.time)}</span>
      <span>Value: {number.format(hoveredLine.series.values[hover.index])}{hoveredLine.series.units ? ` ${hoveredLine.series.units}` : ""}</span>
    </div> : null}
    </div>
    <div className="stock-chart-legend" aria-label="Chart series">
      {lines.map((line) => <button type="button" key={line.key} aria-pressed={!hidden.includes(line.key)} onFocus={() => { const index = line.run.points.findLastIndex((point) => point.time <= playbackTime); if (index >= 0) setHover({ key: line.key, index }); }} onBlur={() => setHover(null)} onClick={() => { setHidden((current) => current.includes(line.key) ? current.filter((key) => key !== line.key) : [...current, line.key]); setHover(null); }}>
        <svg width="20" height="10" aria-hidden="true"><line x1="0" x2="20" y1="5" y2="5" stroke={line.color} strokeWidth="2" strokeDasharray={line.dash} /></svg>
        <span>{line.series.label}{runs.length > 1 ? ` · ${line.run.variantLabel}` : ""}</span>
      </button>)}
    </div>
  </div>;
}
