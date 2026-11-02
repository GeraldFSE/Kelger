"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { SiteNav } from "@/components/site-nav";
import { AdminTabs, AnalyticsMetric } from "@/components/analytics/analytics-ui";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TabsContent } from "@/components/ui/tabs";
import { PresenceAvatarGlyph } from "@/components/presence-avatar";
import { Badge } from "@/components/ui/badge";
import { cloudRpc, configureCloudProject, watchCloud, type ProjectRow } from "@/lib/cloud-projects";
import { defaultPresenceAvatar, type PresenceAvatarId } from "@/lib/presence";

type AdminAccount = {
  id: string;
  email: string;
  display_name: string;
  avatar: string | null;
  created_at: string;
  project_count: number;
  last_activity: string | null;
};

type AdminProject = ProjectRow & {
  owner_email: string;
  owner_name: string;
  owner_avatar: string | null;
  editor_count: number;
  edit_count: number;
  last_activity: string;
  last_editor_id: string | null;
  last_editor_email: string | null;
  last_editor_name: string | null;
  last_editor_avatar: string | null;
};

type AdminOverview = {
  accounts: number;
  projects: number;
  active_projects_7d: number;
  model_changes: number;
  model_changes_7d: number | null;
  active_editors_7d: number;
  recorded_simulations: number;
  simulations_with_errors: number;
  users: AdminAccount[];
  project_rows: AdminProject[];
};

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "—" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function ProjectPerson({
  name,
  email,
  avatar,
  identity,
  emptyLabel,
}: {
  name: string | null;
  email: string | null;
  avatar: string | null;
  identity: string;
  emptyLabel?: string;
}) {
  if (!name && !email) return <span className="text-sm text-ink-soft">{emptyLabel || "No saved edits"}</span>;
  const avatarId = (avatar || defaultPresenceAvatar(identity)) as PresenceAvatarId;
  return (
    <div className="admin-project-creator-person">
      <span className="admin-project-creator-avatar" aria-hidden="true"><PresenceAvatarGlyph avatar={avatarId} /></span>
      <span className="min-w-0">
        <strong>{name || "Kelger user"}</strong>
        {email ? <small>{email}</small> : null}
      </span>
    </div>
  );
}

function ProjectDetails({ project, refresh }: { project: AdminProject; refresh: () => void }) {
  const [task, setTask] = useState(project.task_version);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  return (
    <Dialog>
      <DialogTrigger asChild><Button variant="ghost" size="sm">Details</Button></DialogTrigger>
      <DialogContent className="!max-w-xl">
        <DialogHeader>
          <DialogTitle>{project.title}</DialogTitle>
          <DialogDescription>Project details and recording status.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 border-y border-mist py-4 text-sm">
          <dt className="text-ink-soft">Created by</dt><dd>{project.owner_name} · {project.owner_email}</dd>
          <dt className="text-ink-soft">Created</dt><dd>{formatDate(project.created_at)}</dd>
          <dt className="text-ink-soft">Access</dt><dd className="capitalize">{project.privacy}</dd>
          <dt className="text-ink-soft">Recording</dt><dd>{project.research_consent ? "On · owner consent recorded" : "Off · no research events recorded"}</dd>
          <dt className="text-ink-soft">Saved edits</dt><dd>{project.edit_count} · revision {project.revision}</dd>
        </dl>
        <form noValidate className="space-y-3" onSubmit={async event => {
          event.preventDefault();
          if (!task.trim()) { setError("Enter a task version."); return; }
          setBusy(true);
          setError("");
          try {
            await configureCloudProject(project.id, { task_version: task.trim() });
            toast.success("Task version saved");
            refresh();
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not save the task version.");
          } finally {
            setBusy(false);
          }
        }}>
          <Label htmlFor={`task-version-${project.id}`}>Task version</Label>
          <div className="flex gap-2">
            <Input id={`task-version-${project.id}`} value={task} maxLength={100} disabled={busy} onChange={event => setTask(event.target.value)} />
            <Button type="submit" variant="secondary" disabled={busy || task.trim() === project.task_version}>{busy ? "Saving…" : "Save"}</Button>
          </div>
          {error ? <p className="text-sm text-ink" role="alert">{error}</p> : null}
        </form>
        <DialogFooter>
          <Button asChild><Link href={`/studio/${project.id}`}>Open project</Link></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ResearchConsole({ analytics = false }: { analytics?: boolean }) {
  const router = useRouter();
  const [projects, setProjects] = useState<AdminProject[]>([]);
  const [users, setUsers] = useState<AdminAccount[]>([]);
  const [overview, setOverview] = useState<Omit<AdminOverview, "users" | "project_rows"> | null>(null);
  const [projectPage, setProjectPage] = useState(0);
  const [userPage, setUserPage] = useState(0);
  const [live, setLive] = useState(false);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState("");
  const [loading, setLoading] = useState(true);
  const requestVersion = useRef(0);

  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      const data = await cloudRpc<AdminOverview>("studio_admin_overview", {
        user_offset: userPage * 50,
        project_offset: projectPage * 50,
      });
      if (version !== requestVersion.current) return;
      setOverview({
        accounts: data.accounts,
        projects: data.projects,
        active_projects_7d: data.active_projects_7d,
        model_changes: data.model_changes,
        model_changes_7d: typeof data.model_changes_7d === "number" ? data.model_changes_7d : null,
        active_editors_7d: data.active_editors_7d,
        recorded_simulations: data.recorded_simulations,
        simulations_with_errors: data.simulations_with_errors,
      });
      setUsers(data.users);
      setProjects(data.project_rows);
      setUpdated(new Date().toLocaleTimeString());
      setError("");
    } catch (cause) {
      if (version === requestVersion.current) setError(cause instanceof Error ? cause.message : "Could not refresh data.");
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [projectPage, userPage]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    const stop = watchCloud("kelger:admin", "study_changed", () => void refresh(), setLive);
    return () => { requestVersion.current += 1; window.clearTimeout(timer); stop(); };
  }, [refresh]);

  const changeTab = (value: string) => {
    router.push(value === "analytics" ? "/admin/analytics" : "/admin");
  };

  const reload = () => { setLoading(true); void refresh(); };
  const activeTab = analytics ? "analytics" : "admin";

  return (
    <div className="studio-shell admin-shell">
      <SiteNav studio />
      <main id="main-content" className="admin-page space-y-7">
        <header className="flex flex-wrap items-end justify-between gap-5">
          <div className="space-y-2">
            <h1 className="font-display text-4xl font-semibold tracking-[-0.06em]">{analytics ? "Analytics" : "Administration"}</h1>
            <p className="max-w-2xl text-sm text-ink-soft">{analytics ? "Follow recent project activity and saved modelling operations." : "Review accounts, open projects and follow saved modelling activity."}</p>
            <p role="status" className="text-xs text-ink-soft">
              {loading ? "Loading…" : error ? "Refresh failed" : live ? "Live updates connected" : "Live updates disconnected"}
              {updated ? ` · Updated ${updated}` : ""}
            </p>
          </div>
          <Button variant="secondary" size="sm" disabled={loading} onClick={reload}>{loading ? "Refreshing…" : "Refresh"}</Button>
        </header>

        {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}

        <AdminTabs active={activeTab} onChange={changeTab}>
          <TabsContent value="admin" className="space-y-9">
            <section aria-label="Operational overview" className="grid grid-cols-2 border-y border-mist sm:grid-cols-4">
              <AnalyticsMetric label="Accounts" value={overview?.accounts ?? "—"} detail="Registered accounts" />
              <AnalyticsMetric label="Projects" value={overview?.projects ?? "—"} detail={`${overview?.active_projects_7d ?? "—"} updated in 7 days`} />
              <AnalyticsMetric label="Active editors" value={overview?.active_editors_7d ?? "—"} detail="Saved an edit in 7 days" />
              <AnalyticsMetric label="Model edits" value={overview?.model_changes ?? "—"} detail="Saved across all projects" />
            </section>

            <section aria-labelledby="admin-projects-heading" className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 id="admin-projects-heading" className="font-display text-2xl font-semibold tracking-[-0.04em]">Projects</h2>
                  <p className="mt-1 text-sm text-ink-soft">Open any project for read-only review when you are not an editor.</p>
                </div>
                <span className="text-xs text-ink-soft">Page {projectPage + 1} of {Math.max(1, Math.ceil((overview?.projects ?? 0) / 50))}</span>
              </div>
              <Table className="min-w-[1040px]">
                <TableCaption>Creator, latest saved editor and project access for each record.</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col" className="w-[25%]">Project</TableHead>
                    <TableHead scope="col" className="w-[22%]">Created by</TableHead>
                    <TableHead scope="col" className="w-[22%]">Last edited by</TableHead>
                    <TableHead scope="col">Last activity</TableHead>
                    <TableHead scope="col">Access</TableHead>
                    <TableHead scope="col" className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {projects.map(project => (
                    <TableRow key={project.id}>
                      <TableCell>
                        <strong className="block max-w-[260px] truncate font-semibold">{project.title}</strong>
                        <span className="mt-1 block text-xs text-ink-soft">{project.task_version} · revision {project.revision}</span>
                      </TableCell>
                      <TableCell><ProjectPerson name={project.owner_name} email={project.owner_email} avatar={project.owner_avatar} identity={project.owner_id} /></TableCell>
                      <TableCell>
                        <ProjectPerson name={project.last_editor_name} email={project.last_editor_email} avatar={project.last_editor_avatar} identity={project.last_editor_id || project.id} />
                        {project.edit_count > 0 ? <span className="ml-9 mt-1 block text-xs text-ink-soft">{project.editor_count} editor{project.editor_count === 1 ? "" : "s"}</span> : null}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-ink-soft">
                        {project.last_editor_id ? formatDate(project.last_activity) : "No saved edits"}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <Badge>{project.privacy}</Badge>
                          <span className="text-xs text-ink-soft">Recording {project.research_consent ? "on" : "off"}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button asChild variant="secondary" size="sm"><Link href={`/studio/${project.id}`}>Open</Link></Button>
                          <ProjectDetails project={project} refresh={() => void refresh()} />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {!loading && !projects.length ? <TableRow><TableCell colSpan={6} className="py-10 text-center text-ink-soft">No projects found.</TableCell></TableRow> : null}
                  {loading && !projects.length ? <TableRow><TableCell colSpan={6} className="py-10 text-center text-ink-soft">Loading projects…</TableCell></TableRow> : null}
                </TableBody>
              </Table>
              <nav aria-label="Project pages" className="flex items-center gap-2">
                <Button variant="secondary" size="sm" disabled={projectPage === 0 || loading} onClick={() => { setLoading(true); setProjectPage(value => value - 1); }}>Previous</Button>
                <Button variant="secondary" size="sm" disabled={!overview || (projectPage + 1) * 50 >= overview.projects || loading} onClick={() => { setLoading(true); setProjectPage(value => value + 1); }}>Next</Button>
              </nav>
            </section>

            <section aria-labelledby="admin-users-heading" className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 id="admin-users-heading" className="font-display text-2xl font-semibold tracking-[-0.04em]">Accounts</h2>
                  <p className="mt-1 text-sm text-ink-soft">Account identities and saved project activity. Visible to admins only.</p>
                </div>
                <span className="text-xs text-ink-soft">Page {userPage + 1} of {Math.max(1, Math.ceil((overview?.accounts ?? 0) / 50))}</span>
              </div>
              <Table className="min-w-[760px]">
                <TableCaption>Accounts are ordered by most recent saved project activity.</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col" className="w-[38%]">Account</TableHead>
                    <TableHead scope="col">Projects owned</TableHead>
                    <TableHead scope="col">Joined</TableHead>
                    <TableHead scope="col">Last saved activity</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map(user => (
                    <TableRow key={user.id}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <span className="admin-user-avatar" aria-hidden="true"><PresenceAvatarGlyph avatar={(user.avatar || defaultPresenceAvatar(user.id)) as PresenceAvatarId} /></span>
                          <span className="min-w-0"><strong className="block truncate">{user.display_name}</strong><span className="block break-all text-xs text-ink-soft">{user.email}</span></span>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono">{user.project_count}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-ink-soft">{formatDate(user.created_at)}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-ink-soft">{formatDate(user.last_activity)}</TableCell>
                    </TableRow>
                  ))}
                  {!loading && !users.length ? <TableRow><TableCell colSpan={4} className="py-10 text-center text-ink-soft">No accounts found.</TableCell></TableRow> : null}
                  {loading && !users.length ? <TableRow><TableCell colSpan={4} className="py-10 text-center text-ink-soft">Loading accounts…</TableCell></TableRow> : null}
                </TableBody>
              </Table>
              <nav aria-label="Account pages" className="flex items-center gap-2">
                <Button variant="secondary" size="sm" disabled={userPage === 0 || loading} onClick={() => { setLoading(true); setUserPage(value => value - 1); }}>Previous</Button>
                <Button variant="secondary" size="sm" disabled={!overview || (userPage + 1) * 50 >= overview.accounts || loading} onClick={() => { setLoading(true); setUserPage(value => value + 1); }}>Next</Button>
              </nav>
            </section>
          </TabsContent>

          <TabsContent value="analytics" className="space-y-8">
            <section className="space-y-2">
              <h2 className="font-display text-2xl font-semibold tracking-[-0.04em]">Operational activity</h2>
              <p className="max-w-3xl text-sm text-ink-soft">A concise view of saved project use. These counts describe system activity; they are not performance benchmarks or measured usability outcomes.</p>
            </section>
            <section aria-label="Activity indicators" className="grid grid-cols-2 border-y border-mist sm:grid-cols-3">
              <AnalyticsMetric label="Projects updated · 7 days" value={overview?.active_projects_7d ?? "—"} detail="Project records changed" />
              <AnalyticsMetric label="Active editors · 7 days" value={overview?.active_editors_7d ?? "—"} detail="People with a saved edit" />
              <AnalyticsMetric label="Model edits · 7 days" value={overview?.model_changes_7d ?? "—"} detail={overview?.model_changes_7d == null ? "Available after backend update" : "Saved model operations"} />
              <AnalyticsMetric label="All model edits" value={overview?.model_changes ?? "—"} detail="Across all projects" />
              <AnalyticsMetric label="Recorded simulations" value={overview?.recorded_simulations ?? "—"} detail="Consented projects only" />
              <AnalyticsMetric label="Runs with errors" value={overview?.simulations_with_errors ?? "—"} detail="Among recorded runs" />
            </section>
            <section aria-labelledby="recent-activity-heading" className="space-y-3">
              <div>
                <h3 id="recent-activity-heading" className="font-display text-xl font-semibold tracking-[-0.035em]">Recent project activity</h3>
                <p className="mt-1 text-sm text-ink-soft">Projects with the latest saved model changes, including who made the last edit.</p>
              </div>
              <Table className="min-w-[780px]">
                <TableCaption>Only saved model operations are listed; unsaved cursor and presence events are not included.</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col" className="w-[35%]">Project</TableHead>
                    <TableHead scope="col">Last edited by</TableHead>
                    <TableHead scope="col">Saved changes</TableHead>
                    <TableHead scope="col">Last activity</TableHead>
                    <TableHead scope="col" className="text-right">Open</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {projects.slice(0, 12).map(project => (
                    <TableRow key={project.id}>
                      <TableCell><strong className="block max-w-[260px] truncate">{project.title}</strong><span className="mt-1 block text-xs text-ink-soft">Created by {project.owner_name}</span></TableCell>
                      <TableCell><ProjectPerson name={project.last_editor_name} email={project.last_editor_email} avatar={project.last_editor_avatar} identity={project.last_editor_id || project.id} /></TableCell>
                      <TableCell className="font-mono">{project.edit_count}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-ink-soft">{project.last_editor_id ? formatDate(project.last_activity) : "No saved edits"}</TableCell>
                      <TableCell className="text-right"><Button asChild variant="secondary" size="sm"><Link href={`/studio/${project.id}`}>Open</Link></Button></TableCell>
                    </TableRow>
                  ))}
                  {!loading && !projects.length ? <TableRow><TableCell colSpan={5} className="py-10 text-center text-ink-soft">No recent project activity.</TableCell></TableRow> : null}
                </TableBody>
              </Table>
            </section>
            <p className="text-xs text-ink-soft">Simulation events are counted only for projects with recording consent. Activity does not show who is currently online and is not a usability score.</p>
          </TabsContent>
        </AdminTabs>
      </main>
    </div>
  );
}
