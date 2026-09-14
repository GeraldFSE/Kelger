"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "@bprogress/next/app";
import { Button } from "@/components/ui/button";
import { cloudRpc, listCloudProjects, type ProjectRow } from "@/lib/cloud-projects";
import type { LocalSession } from "@/lib/session-registry";

export function CloudProjectList({ ownerId, drafts }: { ownerId: string; drafts: LocalSession[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<ProjectRow[]>([]);
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [copying, setCopying] = useState("");
  useEffect(() => {
    let active = true;
    void listCloudProjects(page, ownerId).then(data => { if (active) { setRows(data); setError(""); } }).catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, ownerId]);
  async function copy(draft: LocalSession) {
    setCopying(draft.sessionId); setError("");
    const id = crypto.randomUUID();
    try {
      await cloudRpc("studio_create_project", { project_id: id, project_title: draft.title });
      await cloudRpc("studio_apply_operation", { project_id: id, operation: { id: crypto.randomUUID(), sessionId: id, schemaVersion: 1, baseRevision: 0, kind: "import_snapshot", snapshot: { title: draft.title, nodes: draft.nodes, edges: draft.edges } } });
      router.push(`/studio/${id}`);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not copy this draft. Your local model is unchanged."); }
    finally { setCopying(""); }
  }
  return <div className="space-y-6">
    {error ? <p role="alert">{error}</p> : null}
    {loading ? <p role="status">Loading projects…</p> : !rows.length ? <p>No cloud projects yet. Create one above.</p> : null}
    <div className="session-card-grid">{rows.map(row => <article className="session-card p-5 space-y-3" key={row.id}>
      <h3>{row.title}</h3><p className="text-sm text-[#4b4b4b]">Created by you · {row.privacy}</p>
      <p className="text-xs font-mono">Revision {row.revision} · {new Date(row.updated_at).toLocaleDateString()}</p>
      <Button asChild variant="dark" size="sm"><Link href={`/studio/${row.id}`}>Open project</Link></Button>
    </article>)}</div>
    <div className="flex gap-3"><Button disabled={!page || loading} onClick={() => { setLoading(true); setPage(page - 1); }}>Previous</Button><span className="self-center text-sm">Page {page + 1}</span><Button disabled={rows.length < 50 || loading} onClick={() => { setLoading(true); setPage(page + 1); }}>Next</Button></div>
    {drafts.length ? <details className="border-t border-[#d8d8d8] pt-5"><summary>Local drafts on this device ({drafts.length})</summary><p className="my-4 text-sm">Copying uploads the model to your private cloud account. The local copy stays on this device.</p><div className="space-y-3">{drafts.map(d => <div key={d.sessionId} className="flex flex-wrap items-center justify-between gap-3"><span>{d.title} · {d.nodeCount} nodes</span><Button size="sm" disabled={!!copying} onClick={() => void copy(d)}>{copying === d.sessionId ? "Copying…" : "Copy to cloud"}</Button></div>)}</div></details> : null}
  </div>;
}
