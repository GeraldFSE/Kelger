"use client";

import { useEffect, useRef, useState } from "react";
import { loadProjectPreview } from "@/lib/cloud-projects";
import { previewBounds, type ProjectPreview } from "@/lib/project-preview";

export function CloudProjectPreview({ id, revision }: { id: string; revision: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<ProjectPreview | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void loadProjectPreview(id).then(data => { if (active) { setPreview(data); setError(false); } }).catch(() => { if (active) setError(true); });
    }, { rootMargin: "100px" });
    if (ref.current) observer.observe(ref.current);
    return () => { active = false; observer.disconnect(); };
  }, [id, revision]);
  const nodes = new Map(preview?.nodes.map(node => [node.id, node]));
  return <div ref={ref} className={`session-preview${!preview?.nodes.length || error ? " session-preview--empty" : ""}`}>
    {error ? <span className="session-preview-empty-label">Preview unavailable · open project to view</span> : !preview ? <span className="session-preview-empty-label">Loading preview…</span> : !preview.nodes.length ? <span className="session-preview-empty-label">Blank canvas</span> : <>
      <svg viewBox={previewBounds(preview.nodes)} aria-hidden="true" focusable="false">
        {preview.edges.map(edge => { const from = nodes.get(edge.from_node_id); const to = nodes.get(edge.to_node_id); return from && to ? <path key={edge.id} className="session-preview-edge" d={`M${from.x} ${from.y} L${to.x} ${to.y}`} /> : null; })}
        {preview.nodes.map(node => <g key={node.id} transform={`translate(${node.x},${node.y})`}>
          <rect className={`session-preview-node session-preview-node--${node.kind}`} x={-68} y={-18} width={136} height={36} rx={node.kind === "stock" ? 4 : 18} />
          <text textAnchor="middle" dominantBaseline="central">{node.kind === "cloud" ? "Cloud" : (node.label || "Unnamed").slice(0, 19)}{node.label?.length > 19 && node.kind !== "cloud" ? "…" : ""}</text>
        </g>)}
      </svg>
      {preview.partial ? <span className="session-preview-empty-label absolute bottom-2 right-2">Partial preview</span> : null}
    </>}
  </div>;
}
