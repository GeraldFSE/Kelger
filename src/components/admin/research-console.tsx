"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { SiteNav } from "@/components/site-nav";
import { AssistanceControl } from "@/components/admin/assistance-control";
import { AdminTabs } from "@/components/analytics/analytics-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cloudClient, cloudRpc, configureCloudProject, listCloudProjects, watchCloud, type ProjectRow } from "@/lib/cloud-projects";
import { STUDY_ENVIRONMENTS } from "@/lib/study-environments";
import { SCORE_FIELDS, parseScores, displayMean, type ScoreField } from "@/lib/research-results";

const scoreLabels: Record<ScoreField, string> = { pre_score: "Pre-test (%)", post_score: "Post-test (%)", model_score: "Model quality (%)", sensitivity_score: "Sensitivity reasoning (%)", delay_score: "Delay reasoning (%)", duration_minutes: "Task time (minutes)" };
type Group = Record<string, number | string | null>;

function ProjectControls({ project, refresh }: { project: ProjectRow; refresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState(project.task_version);
  const [scores, setScores] = useState<Record<ScoreField, string>>({ pre_score: "", post_score: "", model_score: "", sensitivity_score: "", delay_score: "", duration_minutes: "" });
  const [completed, setCompleted] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!expanded) return;
    let active = true;
    void cloudClient().database.from("studio_outcomes").select("pre_score,post_score,model_score,sensitivity_score,delay_score,duration_minutes,completed").eq("session_id", project.id).maybeSingle().then(({ data, error }) => {
      if (!active) return;
      if (error) { setError(error.message); return; }
      if (data) { setScores(Object.fromEntries(SCORE_FIELDS.map(key => [key, data[key] == null ? "" : String(data[key])])) as Record<ScoreField, string>); setCompleted(data.completed); }
      setLoaded(true);
    });
    return () => { active = false; };
  }, [expanded, project.id]);
  async function save(action: () => Promise<unknown>) {
    setBusy(true); setError("");
    try { await action(); toast.success("Changes saved"); refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not save changes."); }
    finally { setBusy(false); }
  }
  return <article className="border-t border-[#d8d8d8] py-6 space-y-4">
    <div className="flex flex-wrap justify-between gap-3"><div><h3>{project.title}</h3><p className="text-xs text-[#4b4b4b] mt-1 break-all">Owner {project.owner_id} · {project.privacy} · Revision {project.revision}</p></div><Button asChild size="sm"><Link href={`/studio/${project.id}`}>Open project</Link></Button></div>
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Study group for ${project.title}`}>{STUDY_ENVIRONMENTS.map(group => <Button key={group.id} size="sm" disabled={busy || group.id === project.condition} variant={group.id === project.condition ? "dark" : "secondary"} onClick={() => void save(() => configureCloudProject(project.id, { condition: group.id }))}>{group.label}</Button>)}</div>
    <form className="flex flex-wrap gap-3 items-end" onSubmit={e => { e.preventDefault(); void save(() => configureCloudProject(project.id, { task_version: task.trim() })); }}><label className="text-sm space-y-2">Task version<Input value={task} maxLength={100} required onChange={e => setTask(e.target.value)} /></label><Button disabled={busy || task.trim() === project.task_version}>Save task</Button></form>
    <p className="text-sm text-[#4b4b4b]">Research recording: {project.research_consent ? "Consented" : "Off — owner consent required"}. Group and task lock after the first research record.</p>
    {error ? <p role="alert" className="text-sm">{error}</p> : null}
    <details onToggle={e => setExpanded(e.currentTarget.open)}><summary className="cursor-pointer text-sm">Record assessed outcomes</summary><p className="text-sm my-4 text-[#4b4b4b]">Use the same approved scoring rubric across groups. Leave unmeasured values blank; zero means an assessed score of zero.</p>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); void save(() => cloudRpc("studio_score_project", { project_id: project.id, scores: parseScores(scores, completed) })); }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{SCORE_FIELDS.map(key => <label key={key} className="text-sm space-y-2">{scoreLabels[key]}<Input type="number" min={0} max={key === "duration_minutes" ? 10000 : 100} step="any" disabled={!loaded || !project.research_consent || busy} value={scores[key]} onChange={e => setScores({ ...scores, [key]: e.target.value })} /></label>)}</div>
        <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={completed} disabled={!loaded || !project.research_consent || busy} onChange={e => setCompleted(e.target.checked)} />Task completed</label><Button disabled={!loaded || !project.research_consent || busy}>{busy ? "Saving…" : "Save outcomes"}</Button>
      </form>
    </details>
  </article>;
}

const metrics = [
  ["Projects", "projects"], ["Distinct owners", "owners"], ["Consented projects", "consented"], ["Completed tasks", "completed"],
  ["Pre-test mean (%)", "pre_mean", "pre_n"], ["Post-test mean (%)", "post_mean", "post_n"], ["Paired gain (percentage points)", "gain_mean", "paired_n"],
  ["Model quality mean (%)", "model_mean", "model_n"], ["Sensitivity reasoning mean (%)", "sensitivity_mean", "sensitivity_n"], ["Delay reasoning mean (%)", "delay_mean", "delay_n"], ["Task time mean (minutes)", "duration_mean", "duration_n"],
  ["Simulation runs", "simulation_runs"], ["Runs with errors", "failed_runs"], ["Guide requests", "guide_requests"], ["Model operations", "model_changes"],
] as const;

export function ResearchConsole({ analytics = false }: { analytics?: boolean }) {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [page, setPage] = useState(0);
  const [task, setTask] = useState("inventory-v1");
  const [filter, setFilter] = useState("inventory-v1");
  const [live, setLive] = useState(false);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState("");
  const [loading, setLoading] = useState(true);
  const requestVersion = useRef(0);
  const invalidateRequests = useCallback(() => { requestVersion.current += 1; }, []);
  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      if (analytics) {
        const data = await cloudRpc<Group[]>("studio_compare_groups", { task: filter || null });
        if (version !== requestVersion.current) return;
        setGroups(data);
      } else {
        const data = await listCloudProjects(page);
        if (version !== requestVersion.current) return;
        setProjects(data);
      }
      setUpdated(new Date().toLocaleTimeString()); setError("");
    } catch (e) { if (version === requestVersion.current) setError(e instanceof Error ? e.message : "Could not refresh data."); }
    finally { if (version === requestVersion.current) setLoading(false); }
  }, [analytics, filter, page]);
  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    const stop = watchCloud("nodal:admin", "study_changed", () => void refresh(), setLive);
    return () => { invalidateRequests(); window.clearTimeout(timer); stop(); };
  }, [refresh, invalidateRequests]);
  return <div className="studio-shell admin-shell"><SiteNav studio /><main id="main-content" className="admin-page space-y-8">
    <AdminTabs active={analytics ? "analytics" : "admin"} />
    <header className="space-y-3"><h1>{analytics ? "Compare study groups" : "All projects"}</h1><p className="text-[#4b4b4b]">{analytics ? "Assessed outcomes and modelling activity across the three AI-access conditions." : "Manage study assignments and review projects across all accounts."}</p><p role="status" className="text-xs font-mono">{loading ? "Loading…" : error ? "Refresh failed" : live ? "Live updates connected" : "Live updates disconnected"}{updated ? ` · Updated ${updated}` : ""}</p><Button size="sm" onClick={() => void refresh()}>Refresh now</Button></header>
    {error ? <p role="alert">{error}</p> : null}
    {!analytics ? <AssistanceControl /> : null}
    {analytics ? <>
      <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); setFilter(task.trim()); }}><label className="text-sm space-y-2">Task version<Input value={task} onChange={e => setTask(e.target.value)} placeholder="All tasks" /></label><Button>Apply filter</Button></form>
      {!filter ? <p role="note" className="text-sm">All tasks are pooled. Compare the same task version before interpreting score differences.</p> : null}
      <div className="overflow-x-auto"><table className="w-full text-sm text-left"><caption className="text-left pb-4 text-[#4b4b4b]">{filter || "All tasks"} · Live descriptive results, not evidence of a causal effect</caption><thead><tr className="border-b border-[#afafaf]"><th className="py-4 pr-6" scope="col">Measure</th>{STUDY_ENVIRONMENTS.map(g => <th key={g.id} className="p-4 whitespace-nowrap" scope="col">{g.label}</th>)}</tr></thead><tbody>{metrics.map(([label, key, ...sample]) => <tr key={key} className="border-b border-[#d8d8d8]"><th scope="row" className="py-4 pr-6 font-normal">{label}</th>{STUDY_ENVIRONMENTS.map(g => { const row = groups.find(r => r.condition === g.id); return <td key={g.id} className="p-4 font-mono whitespace-nowrap">{!row ? "—" : sample[0] ? displayMean(row[key], row[sample[0]]) : row[key] ?? "—"}</td>; })}</tr>)}</tbody></table></div>
      <p className="text-sm text-[#4b4b4b]">Scores are reviewer-entered, consent-gated and reported with their sample sizes. Paired gain uses only projects with both tests. The unit here is a project, not an independent participant: multiple projects from one owner must be accounted for in formal analysis. Activity counts are process measures, not learning scores. Separate-window AI usage is not observed.</p>
    </> : <><p className="text-sm text-[#4b4b4b]">New projects start with No AI. Assign a condition before research recording begins. Other owners’ private projects open read-only.</p>{!loading && !projects.length ? <p>No projects yet.</p> : null}{projects.map(p => <ProjectControls key={p.id} project={p} refresh={() => void refresh()} />)}<div className="flex gap-3 items-center"><Button disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page + 1}</span><Button disabled={projects.length < 50} onClick={() => setPage(page + 1)}>Next</Button></div></>}
  </main></div>;
}
