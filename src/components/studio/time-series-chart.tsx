"use client";

import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export type ChartPoint = { time: number; value: number; end?: number; label?: string };
export type TimeSeriesLine = {
  key: string; label: string; units?: string; color: string; dash?: string;
  detail?: string; ariaLabel?: string;
  points: ChartPoint[]; markers?: ChartPoint[]; showLine?: boolean; intervals?: boolean;
};
const W = 640, H = 260, LEFT = 72, RIGHT = 16, TOP = 16, BOTTOM = 34;
const PW = W - LEFT - RIGHT, PH = H - TOP - BOTTOM;
const number = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 7 });
const markerTime = (point: ChartPoint) => point.end === undefined ? point.time : point.time + (point.end - point.time) / 2;

/** Shared plotting, navigation, legend and hover behavior for Simulate and Estimate. */
export function TimeSeriesChart({ lines, timeDomain, timeUnit, playbackTime, label }: {
  lines: TimeSeriesLine[]; timeDomain: [number, number]; timeUnit?: string; playbackTime?: number; label: string;
}) {
  const clipId = useId();
  const [view, setView] = useState({ start: 0, span: 1 });
  const [hidden, setHidden] = useState<string[]>([]);
  const [hover, setHover] = useState<{ key: string; index: number; markers: boolean } | null>(null);
  const drag = useRef<{ x: number; start: number } | null>(null);
  const visible = lines.filter(line => !hidden.includes(line.key));
  const [start, end] = timeDomain, duration = Math.max(end - start, 1e-12), through = playbackTime ?? end;
  const low = start + view.start * duration, high = low + view.span * duration;
  let min = 0, max = 1;
  for (const line of visible) for (const point of [...line.points, ...(line.markers ?? [])]) {
    if (point.time <= through) { min = Math.min(min, point.value); max = Math.max(max, point.value); }
  }
  const magnitude = Math.max(Math.abs(min), Math.abs(max), 1), bottom = min / magnitude, range = max / magnitude - bottom;
  const x = (time: number) => LEFT + (time - low) / (high - low) * PW;
  const y = (value: number) => TOP + PH - (value / magnitude - bottom) / range * PH;
  const hoveredLine = visible.find(line => line.key === hover?.key);
  const hoveredPoint = hover && hoveredLine ? (hover.markers ? hoveredLine.markers : hoveredLine.points)?.[hover.index] : undefined;
  const hoverX = hoveredPoint ? x(markerTime(hoveredPoint)) : 0, hoverY = hoveredPoint ? y(hoveredPoint.value) : 0;
  const showTooltip = hoveredPoint && hoveredLine && hoverX >= LEFT && hoverX <= W - RIGHT && hoveredPoint.time <= through;
  function zoom(factor: number) {
    setView(current => {
      const span = Math.min(1, Math.max(.05, current.span * factor));
      return { span, start: Math.max(0, Math.min(1 - span, current.start + (current.span - span) / 2)) };
    });
    setHover(null);
  }
  function pan(direction: number) {
    setView(current => ({ ...current, start: Math.max(0, Math.min(1 - current.span, current.start + direction * current.span / 4)) }));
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
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} style={{ width: "100%", display: "block", touchAction: "pan-y", cursor: view.span < 1 ? "grab" : "crosshair" }}
        onPointerDown={event => { if (event.button !== 0 || view.span === 1) return; drag.current = { x: event.clientX, start: view.start }; event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerUp={event => { drag.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
        onPointerCancel={() => { drag.current = null; setHover(null); }} onLostPointerCapture={() => { drag.current = null; }} onPointerLeave={() => { if (!drag.current) setHover(null); }}
        onPointerMove={event => {
          const box = event.currentTarget.getBoundingClientRect();
          if (!box.width || !box.height) return;
          if (drag.current) {
            const delta = (event.clientX - drag.current.x) / (box.width * PW / W) * view.span;
            setView({ ...view, start: Math.max(0, Math.min(1 - view.span, drag.current.start - delta)) }); setHover(null); return;
          }
          const px = (event.clientX - box.left) / box.width * W, py = (event.clientY - box.top) / box.height * H;
          if (px < LEFT || px > W - RIGHT || py < TOP || py > H - BOTTOM) { setHover(null); return; }
          let nearest: typeof hover = null, distance = Infinity;
          visible.forEach(line => {
            const inspect = (points: ChartPoint[], markers: boolean) => points.forEach((point, index) => {
              const time = markerTime(point);
              if (point.time > through || time < low || time > high) return;
              const d = Math.hypot(x(time) - px, y(point.value) - py);
              if (d <= distance) { distance = d; nearest = { key: line.key, index, markers }; }
            });
            inspect(line.points, false); inspect(line.markers ?? [], true);
          });
          setHover(nearest);
        }}>
        <defs><clipPath id={clipId}><rect x={LEFT} y={TOP - 4} width={PW} height={PH + 8} /></clipPath></defs>
        {[0, 1, 2, 3, 4].map(i => <g key={i}>
          <line x1={LEFT} x2={W - RIGHT} y1={TOP + PH * i / 4} y2={TOP + PH * i / 4} stroke="#e5e5e5" />
          <text x={LEFT - 8} y={TOP + PH * i / 4 + 4} textAnchor="end" fontSize="10" fill="#666">{new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format((max / magnitude - range * i / 4) * magnitude)}</text>
          <text x={LEFT + PW * i / 4} y={H - 12} textAnchor="middle" fontSize="10" fill="#666">{number.format(low + (high - low) * i / 4)}</text>
        </g>)}
        <g clipPath={`url(#${clipId})`}>
          {visible.map(line => <g key={line.key}>
            {line.showLine === false ? null : line.intervals ? line.points.filter(point => point.time <= through).map((point, index) => <line key={index} aria-label={line.ariaLabel ?? line.label} x1={x(point.time)} x2={x(point.end!)} y1={y(point.value)} y2={y(point.value)} stroke={line.color} strokeWidth="2" />)
              : <path aria-label={line.ariaLabel ?? line.label} d={line.points.filter(point => point.time <= through).map((point, index) => `${index ? "L" : "M"}${x(point.time)},${y(point.value)}`).join(" ")} fill="none" stroke={line.color} strokeWidth="2" strokeDasharray={line.dash} vectorEffect="non-scaling-stroke" />}
            {line.markers?.filter(point => point.time <= through).map((point, index) => <circle key={index} cx={x(markerTime(point))} cy={y(point.value)} r="4" fill="#fff" stroke={line.color} strokeWidth="2"><title>{`${line.label}: time ${point.time}${point.end === undefined ? "" : `–${point.end}`}, value ${point.value}`}</title></circle>)}
          </g>)}
          {playbackTime === undefined ? null : <line x1={x(playbackTime)} x2={x(playbackTime)} y1={TOP} y2={TOP + PH} stroke="#999" strokeDasharray="3 4" />}
          {showTooltip ? <circle cx={hoverX} cy={hoverY} r="4" fill={hoveredLine.color} stroke="#fff" strokeWidth="2" /> : null}
        </g>
        <text x={LEFT + PW / 2} y={H - 2} textAnchor="middle" fontSize="10" fill="#666">Time{timeUnit ? ` (${timeUnit})` : ""}</text>
      </svg>
      {showTooltip ? <div className="stock-chart-point-tooltip" role="status" style={{ left: `${hoverX / W * 100}%`, top: `${hoverY / H * 100}%`, transform: `translate(${hoverX > W / 2 ? "calc(-100% - 12px)" : "12px"}, ${hoverY > H / 2 ? "calc(-100% - 12px)" : "12px"})` }}>
        <strong>{hoveredLine.label}</strong>{hoveredLine.detail ? <span>{hoveredLine.detail}</span> : null}{hoveredPoint.label ? <span>{hoveredPoint.label}</span> : null}
        <span>Time: {number.format(hoveredPoint.time)}{hoveredPoint.end === undefined ? "" : `–${number.format(hoveredPoint.end)}`}{timeUnit ? ` ${timeUnit}` : ""}</span>
        <span>Value: {number.format(hoveredPoint.value)}{hoveredLine.units ? ` ${hoveredLine.units}` : ""}</span>
      </div> : null}
    </div>
    <div className="stock-chart-legend" aria-label="Chart series">
      {lines.map(line => <button type="button" key={line.key} aria-pressed={!hidden.includes(line.key)} onFocus={() => {
        const index = line.points.findLastIndex(point => point.time <= through && markerTime(point) >= low && markerTime(point) <= high);
        if (index >= 0) setHover({ key: line.key, index, markers: false });
      }} onBlur={() => setHover(null)} onClick={() => { setHidden(current => current.includes(line.key) ? current.filter(key => key !== line.key) : [...current, line.key]); setHover(null); }}>
        <svg width="20" height="10" aria-hidden="true"><line x1="0" x2="20" y1="5" y2="5" stroke={line.color} strokeWidth="2" strokeDasharray={line.dash} /></svg>
        <span>{line.label}{line.detail ? ` · ${line.detail}` : ""}</span>
      </button>)}
    </div>
  </div>;
}
