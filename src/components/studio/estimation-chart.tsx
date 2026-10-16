"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import type { SeriesComparison } from "@/lib/estimation";

const W = 640, H = 250, L = 64, R = 18, T = 20, B = 36;
const fmt = (v: number) => new Intl.NumberFormat("en", { maximumSignificantDigits: 5 }).format(v);

export function EstimationChart({ comparison: c, timeUnit }: { comparison: SeriesComparison; timeUnit?: string }) {
  const id = useId();
  const [zoom, setZoom] = useState({ start: 0, span: 1 });
  const interval = c.measurement === "total" || c.measurement === "average";
  const start = c.times[0], duration = Math.max(1e-12, c.times.at(-1)! - start);
  const low = start + duration * zoom.start, high = low + duration * zoom.span;
  const data = interval ? c.observations.flatMap(o => [o.value, o.baseline, ...(o.fitted === undefined ? [] : [o.fitted])]) : [...c.baseline, ...(c.fitted ?? []), ...c.observations.map(o => o.value)];
  const min = data.reduce((a, v) => Math.min(a, v), 0), max = data.reduce((a, v) => Math.max(a, v), min + 1), range = max - min;
  const x = (v: number) => L + (v - low) / (high - low) * (W - L - R);
  const y = (v: number) => T + (1 - (v - min) / range) * (H - T - B);
  const path = (values: number[]) => values.map((v, i) => `${i ? "L" : "M"}${x(c.times[i])},${y(v)}`).join(" ");
  const [focus, setFocus] = useState<number | null>(null);
  return <figure className="estimation-chart">
    <figcaption><strong>{c.target.label}</strong><span>{c.units || "Units unspecified"}{interval ? ` · ${c.measurement === "total" ? "Interval totals" : "Interval averages"}` : ""}</span></figcaption>
    <div className="stock-chart-controls" aria-label={`Chart navigation for ${c.target.label}`}>
      <Button size="sm" variant="ghost" disabled={zoom.span <= 0.125} onClick={() => setZoom(z => ({ ...z, span: z.span / 2 }))}>Zoom in</Button>
      <Button size="sm" variant="ghost" disabled={zoom.start === 0} onClick={() => setZoom(z => ({ ...z, start: Math.max(0, z.start - z.span / 2) }))}>Earlier</Button>
      <Button size="sm" variant="ghost" disabled={zoom.start + zoom.span >= 1} onClick={() => setZoom(z => ({ ...z, start: Math.min(1 - z.span, z.start + z.span / 2) }))}>Later</Button>
      <Button size="sm" variant="ghost" onClick={() => setZoom({ start: 0, span: 1 })}>Reset view</Button>
    </div>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${c.target.label}: observed data, baseline${c.fitted ? " and fitted model" : ""}`}>
      <defs><clipPath id={id}><rect x={L} y={T - 5} width={W - L - R} height={H - T - B + 10} /></clipPath></defs>
      {[0, 1, 2, 3, 4].map(i => <g key={i}><line x1={L} x2={W - R} y1={y(min + range * i / 4)} y2={y(min + range * i / 4)} stroke="#e5e5e5" /><text x={L - 8} y={y(min + range * i / 4) + 4} textAnchor="end" fontSize="10" fill="#555">{fmt(min + range * i / 4)}</text><text x={L + (W - L - R) * i / 4} y={H - 17} textAnchor="middle" fontSize="10" fill="#555">{fmt(low + (high - low) * i / 4)}</text></g>)}
      <g clipPath={`url(#${id})`}>
        {!interval ? <><path d={path(c.baseline)} fill="none" stroke="#777" strokeWidth="2" strokeDasharray="7 4" />{c.fitted ? <path d={path(c.fitted)} fill="none" stroke="#111" strokeWidth="2" /> : null}</> : null}
        {c.observations.map((o, i) => <g key={i} onMouseEnter={() => setFocus(i)} onMouseLeave={() => setFocus(null)}>
          {interval ? <><line x1={x(o.time)} x2={x(o.end!)} y1={y(o.baseline)} y2={y(o.baseline)} stroke="#777" strokeWidth="2" strokeDasharray="7 4" />{o.fitted !== undefined ? <line x1={x(o.time)} x2={x(o.end!)} y1={y(o.fitted)} y2={y(o.fitted)} stroke="#111" strokeWidth="2" /> : null}</> : null}
          <circle cx={x(interval ? (o.time + o.end!) / 2 : o.time)} cy={y(o.value)} r="4" fill="white" stroke="#111" strokeWidth="2"><title>{`${o.time}${o.end === undefined ? "" : `–${o.end}`}: observed ${fmt(o.value)}, baseline ${fmt(o.baseline)}${o.fitted === undefined ? "" : `, fitted ${fmt(o.fitted)}`}`}</title></circle>
        </g>)}
      </g><text x={W / 2} y={H - 2} textAnchor="middle" fontSize="10" fill="#555">Time{timeUnit ? ` (${timeUnit})` : ""}</text>
    </svg>
    <div className="estimation-legend"><span>○ Observed</span><span>┄ Baseline</span>{c.fitted ? <span>━ Fitted</span> : null}</div>
    {focus !== null ? <p className="estimation-hint" role="status">Observed {fmt(c.observations[focus].value)} · Baseline {fmt(c.observations[focus].baseline)}{c.observations[focus].fitted === undefined ? "" : ` · Fitted ${fmt(c.observations[focus].fitted!)}`}</p> : null}
  </figure>;
}
