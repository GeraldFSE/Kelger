"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { SiteNav } from "@/components/site-nav";
import { AnalyticsMetric } from "@/components/analytics/analytics-ui";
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
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PresenceAvatarGlyph } from "@/components/presence-avatar";
import { Badge } from "@/components/ui/badge";
import { cloudRpc, watchCloud, type ProjectRow } from "@/lib/cloud-projects";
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
  active_editors_7d: number;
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
  emptyLabel = "No recent activity",
}: {
  name: string | null;
  email: string | null;
  avatar: string | null;
  identity: string;
  emptyLabel?: string;
}) {
  if (!name && !email) return <span className="text-sm text-ink-soft">{emptyLabel}</span>;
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

function ProjectDetails({ project }: { project: AdminProject }) {
  return (
    <Dialog>
      <DialogTrigger asChild><Button variant="ghost" size="sm">Details</Button></DialogTrigger>
      <DialogContent className="!max-w-xl">
        <DialogHeader>
          <DialogTitle>{project.title}</DialogTitle>
          <DialogDescription>Project details.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 border-y border-mist py-4 text-sm">
          <dt className="text-ink-soft">Created by</dt><dd><ProjectPerson name={project.owner_name} email={project.owner_email} avatar={project.owner_avatar} identity={project.owner_id} emptyLabel="Creator unavailable" /></dd>
          <dt className="text-ink-soft">Created</dt><dd>{formatDate(project.created_at)}</dd>
          <dt className="text-ink-soft">Access</dt><dd className="capitalize">{project.privacy}</dd>
        </dl>
        <DialogFooter>
          <Button asChild><Link href={`/studio/${project.id}`}>Open project</Link></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ResearchConsole() {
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
        active_editors_7d: data.active_editors_7d,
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

  const reload = () => { setLoading(true); void refresh(); };

  return (
    <div className="studio-shell admin-shell">
      <SiteNav studio />
      <main id="main-content" className="admin-page space-y-7">
        <header className="flex flex-wrap items-end justify-between gap-5">
          <div className="space-y-2">
            <h1 className="font-display text-4xl font-semibold tracking-[-0.06em]">Admin</h1>
            <p className="max-w-2xl text-sm text-ink-soft">Review accounts, project owners and recent activity.</p>
            <p role="status" className="text-xs text-ink-soft">
              {loading ? "Loading…" : error ? "Refresh failed" : live ? "Live updates connected" : "Live updates disconnected"}
              {updated ? ` · Updated ${updated}` : ""}
            </p>
          </div>
          <Button variant="secondary" size="sm" disabled={loading} onClick={reload}>{loading ? "Refreshing…" : "Refresh"}</Button>
        </header>

        {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}

        <div className="space-y-9">
            <section aria-label="Operational overview" className="grid grid-cols-2 border-y border-mist sm:grid-cols-3">
              <AnalyticsMetric label="Accounts" value={overview?.accounts ?? "—"} detail="Registered accounts" />
              <AnalyticsMetric label="Projects" value={overview?.projects ?? "—"} detail={`${overview?.active_projects_7d ?? "—"} updated in 7 days`} />
              <AnalyticsMetric label="Active editors" value={overview?.active_editors_7d ?? "—"} detail="Accounts active in projects in 7 days" />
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
                <TableCaption>Creator, latest editor and project access for each project.</TableCaption>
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
                      </TableCell>
                      <TableCell><ProjectPerson name={project.owner_name} email={project.owner_email} avatar={project.owner_avatar} identity={project.owner_id} /></TableCell>
                      <TableCell>
                        <ProjectPerson name={project.last_editor_name} email={project.last_editor_email} avatar={project.last_editor_avatar} identity={project.last_editor_id || project.id} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-ink-soft">
                        {project.last_editor_id ? formatDate(project.last_activity) : "No activity yet"}
                      </TableCell>
                      <TableCell>
                        <Badge>{project.privacy}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button asChild variant="secondary" size="sm"><Link href={`/studio/${project.id}`}>Open</Link></Button>
                          <ProjectDetails project={project} />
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
                  <p className="mt-1 text-sm text-ink-soft">Account identities and recent project activity. Visible to admins only.</p>
                </div>
                <span className="text-xs text-ink-soft">Page {userPage + 1} of {Math.max(1, Math.ceil((overview?.accounts ?? 0) / 50))}</span>
              </div>
              <Table className="min-w-[760px]">
                <TableCaption>Accounts are ordered by recent project activity.</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col" className="w-[38%]">Account</TableHead>
                    <TableHead scope="col">Projects owned</TableHead>
                    <TableHead scope="col">Joined</TableHead>
                    <TableHead scope="col">Last activity</TableHead>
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
        </div>
      </main>
    </div>
  );
}
