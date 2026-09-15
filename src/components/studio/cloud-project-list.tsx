"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { listCloudProjects, type ProjectRow } from "@/lib/cloud-projects";

export function CloudProjectList({ ownerId, onCreate }: { ownerId: string; onCreate: () => void }) {
  const [rows, setRows] = useState<ProjectRow[]>([]);
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [hasNext, setHasNext] = useState(false);
  useEffect(() => {
    let active = true;
    void listCloudProjects(page, ownerId, true).then(data => { if (active) { setRows(data.slice(0, 50)); setHasNext(data.length > 50); setError(""); } }).catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, ownerId]);
  return <div className="space-y-6">
    {error ? <p role="alert">{error}</p> : null}
    {loading ? <p role="status">Loading projects…</p> : !error && !rows.length ? <div className="flex min-h-60 flex-col items-center justify-center gap-3 rounded-[14px] border border-dashed border-mist bg-panel px-6 py-10 text-center">
      <h3 className="text-lg font-semibold">No projects yet</h3>
      <p className="max-w-sm text-sm leading-relaxed text-ink-soft">Start with a blank canvas and build your first model. Your saved projects will appear here.</p>
      <Button className="mt-2" size="sm" onClick={onCreate}>Create project</Button>
    </div> : null}
    <div className="session-card-grid">{rows.map(row => <article className="session-card p-5 space-y-3" key={row.id}>
      <h3>{row.title}</h3><p className="text-sm text-[#4b4b4b]">Created by you · {row.privacy}</p>
      <p className="text-xs font-mono">Revision {row.revision} · {new Date(row.updated_at).toLocaleDateString()}</p>
      <Button asChild variant="dark" size="sm"><Link href={`/studio/${row.id}`}>Open project</Link></Button>
    </article>)}</div>
    {page > 0 || hasNext ? <nav aria-label="Project pages" className="flex gap-3"><Button disabled={!page || loading} onClick={() => { setLoading(true); setPage(page - 1); }}>Previous</Button><span className="self-center text-sm">Page {page + 1}</span><Button disabled={!hasNext || loading} onClick={() => { setLoading(true); setPage(page + 1); }}>Next</Button></nav> : null}
  </div>;
}
