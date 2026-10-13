"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { SiteNav } from "@/components/site-nav";
import { AssistanceControl } from "@/components/admin/assistance-control";
import { AdminTabs } from "@/components/analytics/analytics-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cloudRpc, configureCloudProject, listCloudProjects, watchCloud, type ProjectRow } from "@/lib/cloud-projects";
import { summarizeUxActivity, type LegacyActivity } from "@/lib/ux-analytics";

function ProjectControls({ project, refresh }: { project: ProjectRow; refresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState(project.task_version);
  const [error, setError] = useState("");
  return <article className="border-t border-mist py-6 space-y-4">
    <div className="flex flex-wrap justify-between gap-3"><div><h3>{project.title}</h3><p className="text-xs text-ink-soft mt-1 break-all">Owner {project.owner_id} · {project.privacy} · Revision {project.revision}</p></div><Button asChild size="sm"><Link href={`/studio/${project.id}`}>Open project</Link></Button></div>
    <form noValidate className="flex flex-wrap gap-3 items-end" onSubmit={async e => {
      e.preventDefault();
      if (!task.trim()) { setError("Enter a task version."); return; }
      setBusy(true); setError("");
      try { await configureCloudProject(project.id, { task_version: task.trim() }); toast.success("Task saved"); refresh(); }
      catch (e) { setError(e instanceof Error ? e.message : "Could not save task."); }
      finally { setBusy(false); }
    }}><label className="text-sm space-y-2">Task version<Input value={task} maxLength={100} disabled={busy} onChange={e => setTask(e.target.value)} /></label><Button disabled={busy || task.trim() === project.task_version}>{busy ? "Saving…" : "Save task"}</Button></form>
    <p className="text-sm text-ink-soft">Research recording: {project.research_consent ? "Consented" : "Off — owner consent required"}. Task versions lock after recording begins.</p>
    {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
  </article>;
}

const metrics = [
  ["Projects", "projects"], ["Consented projects", "consented"],
  ["Simulation runs", "simulation_runs"], ["Runs with errors", "failed_runs"],
  ["Assistant requests", "guide_requests"], ["Model operations", "model_changes"],
] as const;

export function ResearchConsole({ analytics = false }: { analytics?: boolean }) {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [activity, setActivity] = useState<ReturnType<typeof summarizeUxActivity> | null>(null);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [task, setTask] = useState("");
  const [filter, setFilter] = useState("");
  const [live, setLive] = useState(false);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState("");
  const [loading, setLoading] = useState(true);
  const requestVersion = useRef(0);
  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      if (analytics) {
        // Keep the existing endpoint/schema for historical data compatibility.
        const data = await cloudRpc<LegacyActivity[]>("studio_compare_groups", { task: filter || null });
        if (version !== requestVersion.current) return;
        setActivity(summarizeUxActivity(data));
      } else {
        const data = await listCloudProjects(page, undefined, true);
        if (version !== requestVersion.current) return;
        setProjects(data.slice(0, 50)); setHasNext(data.length > 50);
      }
      setUpdated(new Date().toLocaleTimeString()); setError("");
    } catch (e) { if (version === requestVersion.current) setError(e instanceof Error ? e.message : "Could not refresh data."); }
    finally { if (version === requestVersion.current) setLoading(false); }
  }, [analytics, filter, page]);
  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    const stop = watchCloud("kelger:admin", "study_changed", () => void refresh(), setLive);
    return () => { requestVersion.current += 1; window.clearTimeout(timer); stop(); };
  }, [refresh]);
  return <div className="studio-shell admin-shell"><SiteNav studio /><main id="main-content" className="admin-page space-y-8">
    <AdminTabs active={analytics ? "analytics" : "admin"} />
    <header className="space-y-3"><h1>{analytics ? "User-experience analytics" : "All projects"}</h1><p className="text-ink-soft">{analytics ? "Review modelling activity to identify friction in the user experience." : "Review projects across all accounts and manage the UX pilot. Everyone has the same assistant eligibility; there are no study groups."}</p><p role="status" className="text-xs font-mono">{loading ? "Loading…" : error ? "Refresh failed" : live ? "Live updates connected" : "Live updates disconnected"}{updated ? ` · Updated ${updated}` : ""}</p><Button size="sm" onClick={() => void refresh()}>Refresh now</Button></header>
    {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
    {!analytics ? <AssistanceControl /> : null}
    {analytics ? <>
      <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); setLoading(true); const next = task.trim(); if (next === filter) void refresh(); else setFilter(next); }}><label className="text-sm space-y-2">Task version<Input value={task} onChange={e => setTask(e.target.value)} placeholder="All tasks" /></label><Button>Apply filter</Button></form>
      <div className="overflow-x-auto"><table className="w-full text-sm text-left"><caption className="text-left pb-4 text-ink-soft">{filter || "All tasks"} · Operational activity, including historical records; not learning outcomes or measured usability</caption><thead><tr className="border-b border-mist"><th className="py-4 pr-6" scope="col">Measure</th><th className="p-4" scope="col">Total</th></tr></thead><tbody>{metrics.map(([label, key]) => <tr key={key} className="border-b border-mist"><th scope="row" className="py-4 pr-6 font-normal">{label}</th><td className="p-4 font-mono">{activity && !loading && !error ? activity[key] : "—"}</td></tr>)}</tbody></table></div>
      <section className="space-y-2"><h2 className="text-lg">UX evaluation measures</h2><p className="text-sm text-ink-soft">Task completion, task time, ease-of-use ratings and participant feedback: not collected by this view yet. Finalise the protocol and instruments with the supervisor before adding collection. Activity alone is not evidence of a good experience.</p><p className="text-sm text-ink-soft">Project counts are not participant counts. Existing learning-score records are preserved but are not shown or reused as UX scores. Use approved task versions to separate pilot rounds.</p></section>
    </> : <><p className="text-sm text-ink-soft">No group assignment is required. Other owners’ private projects open read-only.</p>{!loading && !projects.length ? <p>No projects yet.</p> : null}{projects.map(p => <ProjectControls key={p.id} project={p} refresh={() => void refresh()} />)}{page > 0 || hasNext ? <nav aria-label="Project pages" className="flex gap-3 items-center"><Button disabled={!page || loading} onClick={() => { setLoading(true); setPage(page - 1); }}>Previous</Button><span>Page {page + 1}</span><Button disabled={!hasNext || loading} onClick={() => { setLoading(true); setPage(page + 1); }}>Next</Button></nav> : null}</>}
  </main></div>;
}
