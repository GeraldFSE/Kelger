"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { SiteNav } from "@/components/site-nav";
import { AssistanceControl } from "@/components/admin/assistance-control";
import { AdminTabs, AnalyticsMetric } from "@/components/analytics/analytics-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PresenceAvatarGlyph } from "@/components/presence-avatar";
import { cloudRpc, configureCloudProject, watchCloud, type ProjectRow } from "@/lib/cloud-projects";
import { summarizeUxActivity, type LegacyActivity } from "@/lib/ux-analytics";
import { defaultPresenceAvatar, type PresenceAvatarId } from "@/lib/presence";

type AdminAccount = { id: string; email: string; display_name: string; avatar: string | null; created_at: string; project_count: number; last_activity: string | null };
type AdminProject = ProjectRow & { owner_email: string; owner_name: string; editor_count: number; last_activity: string; last_editor_email: string | null; last_editor_name: string | null };
type AdminOverview = { accounts: number; projects: number; active_projects_7d: number; model_changes: number; active_editors_7d: number; recorded_simulations: number; simulations_with_errors: number; users: AdminAccount[]; project_rows: AdminProject[] };

function formatDate(value: string | null) {
  if (!value) return "No saved activity";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "—" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function ProjectControls({ project, refresh }: { project: AdminProject; refresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState(project.task_version);
  const [error, setError] = useState("");
  return <article className="border-t border-mist py-6 space-y-4">
    <div className="flex flex-wrap justify-between gap-3"><div><h3>{project.title}</h3><p className="text-xs text-ink-soft mt-1">Created by {project.owner_name} · {project.owner_email} · {project.privacy} · Revision {project.revision}</p><p className="text-xs text-ink-soft mt-1">Last activity {formatDate(project.last_activity)} · {project.editor_count} editor{project.editor_count === 1 ? "" : "s"}{project.last_editor_name || project.last_editor_email ? ` · Last edited by ${project.last_editor_name || project.last_editor_email}${project.last_editor_name && project.last_editor_email ? ` (${project.last_editor_email})` : ""}` : ""}</p></div><Button asChild size="sm"><Link href={`/studio/${project.id}`}>Open project</Link></Button></div>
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
  const [projects, setProjects] = useState<AdminProject[]>([]);
  const [users, setUsers] = useState<AdminAccount[]>([]);
  const [overview, setOverview] = useState<Omit<AdminOverview, "users" | "project_rows"> | null>(null);
  const [activity, setActivity] = useState<ReturnType<typeof summarizeUxActivity> | null>(null);
  const [projectPage, setProjectPage] = useState(0);
  const [userPage, setUserPage] = useState(0);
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
        const data = await cloudRpc<AdminOverview>("studio_admin_overview", {
          user_offset: userPage * 50,
          project_offset: projectPage * 50,
        });
        if (version !== requestVersion.current) return;
        setOverview({ accounts: data.accounts, projects: data.projects, active_projects_7d: data.active_projects_7d, model_changes: data.model_changes, active_editors_7d: data.active_editors_7d, recorded_simulations: data.recorded_simulations, simulations_with_errors: data.simulations_with_errors });
        setUsers(data.users); setProjects(data.project_rows);
      }
      setUpdated(new Date().toLocaleTimeString()); setError("");
    } catch (e) { if (version === requestVersion.current) setError(e instanceof Error ? e.message : "Could not refresh data."); }
    finally { if (version === requestVersion.current) setLoading(false); }
  }, [analytics, filter, projectPage, userPage]);
  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    const stop = watchCloud("kelger:admin", "study_changed", () => void refresh(), setLive);
    return () => { requestVersion.current += 1; window.clearTimeout(timer); stop(); };
  }, [refresh]);
  return <div className="studio-shell admin-shell"><SiteNav studio /><main id="main-content" className="admin-page space-y-8">
    <AdminTabs active={analytics ? "analytics" : "admin"} />
    <header className="space-y-3"><h1>{analytics ? "User-experience analytics" : "Administration"}</h1><p className="text-ink-soft">{analytics ? "Review modelling activity to identify friction in the user experience." : "Review accounts, project activity and the operational health of Kelger."}</p><p role="status" className="text-xs font-mono">{loading ? "Loading…" : error ? "Refresh failed" : live ? "Live updates connected" : "Live updates disconnected"}{updated ? ` · Updated ${updated}` : ""}</p><Button size="sm" onClick={() => void refresh()}>Refresh now</Button></header>
    {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
    {!analytics ? <AssistanceControl /> : null}
    {analytics ? <>
      <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); setLoading(true); const next = task.trim(); if (next === filter) void refresh(); else setFilter(next); }}><label className="text-sm space-y-2">Task version<Input value={task} onChange={e => setTask(e.target.value)} placeholder="All tasks" /></label><Button>Apply filter</Button></form>
      <div className="overflow-x-auto"><table className="w-full text-sm text-left"><caption className="text-left pb-4 text-ink-soft">{filter || "All tasks"} · Operational activity, including historical records; not learning outcomes or measured usability</caption><thead><tr className="border-b border-mist"><th className="py-4 pr-6" scope="col">Measure</th><th className="p-4" scope="col">Total</th></tr></thead><tbody>{metrics.map(([label, key]) => <tr key={key} className="border-b border-mist"><th scope="row" className="py-4 pr-6 font-normal">{label}</th><td className="p-4 font-mono">{activity && !loading && !error ? activity[key] : "—"}</td></tr>)}</tbody></table></div>
      <section className="space-y-2"><h2 className="text-lg">UX evaluation measures</h2><p className="text-sm text-ink-soft">Task completion, task time, ease-of-use ratings and participant feedback: not collected by this view yet. Finalise the protocol and instruments with the supervisor before adding collection. Activity alone is not evidence of a good experience.</p><p className="text-sm text-ink-soft">Project counts are not participant counts. Existing learning-score records are preserved but are not shown or reused as UX scores. Use approved task versions to separate pilot rounds.</p></section>
    </> : <>
      <section aria-label="Operational indicators" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <AnalyticsMetric label="Accounts" value={overview?.accounts ?? "—"} detail="Registered accounts" />
        <AnalyticsMetric label="Projects" value={overview?.projects ?? "—"} detail={`${overview?.active_projects_7d ?? "—"} updated in the last 7 days`} />
        <AnalyticsMetric label="Active editors" value={overview?.active_editors_7d ?? "—"} detail="Saved an edit in the last 7 days" />
        <AnalyticsMetric label="Saved model edits" value={overview?.model_changes ?? "—"} detail="Across all projects" />
        <AnalyticsMetric label="Recorded simulations" value={overview?.recorded_simulations ?? "—"} detail="Consented projects only" />
        <AnalyticsMetric label="Runs with errors" value={overview?.simulations_with_errors ?? "—"} detail="Among recorded simulations" />
      </section>
      <section className="space-y-3" aria-labelledby="admin-users-heading">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 id="admin-users-heading" className="text-xl">All users</h2><p className="text-sm text-ink-soft">Accounts and their saved project activity. Email addresses are visible to admins only.</p></div><span className="text-xs text-ink-soft">Page {userPage + 1} · {overview?.accounts ?? 0} accounts</span></div>
        <div className="overflow-x-auto rounded-xl border border-mist"><table className="w-full min-w-[720px] text-sm text-left"><caption className="sr-only">All user accounts with project counts and latest saved activity</caption><thead><tr className="border-b border-mist bg-panel"><th scope="col" className="px-4 py-3">User</th><th scope="col" className="px-4 py-3">Projects</th><th scope="col" className="px-4 py-3">Joined</th><th scope="col" className="px-4 py-3">Last saved activity</th></tr></thead><tbody>{users.map(user => <tr key={user.id} className="border-b border-mist last:border-0"><td className="px-4 py-3"><div className="flex items-center gap-3"><span className="admin-user-avatar"><PresenceAvatarGlyph avatar={(user.avatar || defaultPresenceAvatar(user.id)) as PresenceAvatarId} /></span><span className="min-w-0"><strong className="block truncate">{user.display_name}</strong><span className="block break-all text-xs text-ink-soft">{user.email}</span></span></div></td><td className="px-4 py-3 font-mono">{user.project_count}</td><td className="px-4 py-3 text-ink-soft">{formatDate(user.created_at)}</td><td className="px-4 py-3 text-ink-soft">{formatDate(user.last_activity)}</td></tr>)}{!loading && !users.length ? <tr><td colSpan={4} className="px-4 py-8 text-center text-ink-soft">No accounts found.</td></tr> : null}</tbody></table></div>
        <nav aria-label="User pages" className="flex items-center gap-3"><Button variant="secondary" size="sm" disabled={userPage === 0 || loading} onClick={() => { setLoading(true); setUserPage(value => value - 1); }}>Previous users</Button><Button variant="secondary" size="sm" disabled={!overview || (userPage + 1) * 50 >= overview.accounts || loading} onClick={() => { setLoading(true); setUserPage(value => value + 1); }}>Next users</Button></nav>
      </section>
      <section aria-labelledby="admin-projects-heading" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 id="admin-projects-heading" className="text-xl">Projects and activity</h2><p className="text-sm text-ink-soft">Saved edits identify the last editor and number of distinct collaborators recorded for each project. Other owners’ private projects open read-only.</p></div><span className="text-xs text-ink-soft">Page {projectPage + 1} · {overview?.projects ?? 0} projects</span></div>
        {!loading && !projects.length ? <p>No projects yet.</p> : null}
        {projects.map(project => <ProjectControls key={project.id} project={project} refresh={() => void refresh()} />)}
        <nav aria-label="Project pages" className="flex items-center gap-3"><Button variant="secondary" size="sm" disabled={projectPage === 0 || loading} onClick={() => { setLoading(true); setProjectPage(value => value - 1); }}>Previous projects</Button><Button variant="secondary" size="sm" disabled={!overview || (projectPage + 1) * 50 >= overview.projects || loading} onClick={() => { setLoading(true); setProjectPage(value => value + 1); }}>Next projects</Button></nav>
      </section>
      <p className="text-xs text-ink-soft">These are operational indicators from existing saved project data. They are not live online status, performance benchmarks, or measured usability outcomes. Simulation logs are available only where project recording consent is enabled.</p>
    </>}
  </main></div>;
}
