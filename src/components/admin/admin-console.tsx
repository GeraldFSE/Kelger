"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { AdminTabs } from "@/components/analytics/analytics-ui";
import { PresenceAvatarGlyph } from "@/components/presence-avatar";
import { SiteNav } from "@/components/site-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { clearStudyUserAssignment, DEFAULT_USER_CONDITION, getDefaultStudyCondition, getStudyAssignment, getStudyEnvironment, getStudyUserAssignment, listStudyAssignments, listStudyUserAssignments, listStudyUsers, setDefaultStudyCondition, setStudyAssignment, setStudyUserAssignment, STUDY_ENVIRONMENTS, type StudyCondition, type StudyUser } from "@/lib/study-environments";
import { listLocalSessions, type LocalSession, type SessionPerson } from "@/lib/session-registry";

function formatUpdatedAt(updatedAt: string) {
  const date = Date.parse(updatedAt);
  if (!Number.isFinite(date)) return "Not assigned";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

function environmentTone(condition: StudyCondition) {
  return "neutral" as const;
}

function ConditionButtons({ value, onChange, ariaLabel, hasSelection = true }: { value: StudyCondition; onChange: (condition: StudyCondition) => void; ariaLabel: string; hasSelection?: boolean }) {
  return (
    <div className="admin-condition-picker" role="group" aria-label={ariaLabel}>
      {STUDY_ENVIRONMENTS.map((environment) => (
        <Button key={environment.id} type="button" size="sm" variant={hasSelection && value === environment.id ? "dark" : "secondary"} onClick={() => onChange(environment.id)}>
          {environment.label}
        </Button>
      ))}
    </div>
  );
}

function ConditionIllustration({ condition }: { condition: StudyCondition }) {
  return (
    <div className={`admin-condition-illustration admin-condition-illustration--${condition}`} aria-hidden="true">
      <svg viewBox="0 0 220 72" focusable="false">
        <rect className="admin-condition-illustration-canvas" x="1" y="6" width={condition === "no_ai" ? "218" : "126"} height="60" rx="8" />
        <path className="admin-condition-illustration-edge" d="M22 42 C42 25 54 25 74 38 S101 48 113 27" />
        <circle className="admin-condition-illustration-node" cx="22" cy="42" r="5" />
        <circle className="admin-condition-illustration-node" cx="74" cy="38" r="5" />
        <circle className="admin-condition-illustration-node" cx="113" cy="27" r="5" />
        {condition === "external_ai" ? (
          <>
            <path className="admin-condition-illustration-divider" d="M140 6 V66" />
            <rect className="admin-condition-illustration-window" x="153" y="16" width="54" height="40" rx="6" />
            <path className="admin-condition-illustration-window-line" d="M162 28 H198 M162 35 H191 M162 42 H197" />
          </>
        ) : null}
        {condition === "integrated_ai" ? (
          <>
            <path className="admin-condition-illustration-divider" d="M140 6 V66" />
            <rect className="admin-condition-illustration-window" x="153" y="16" width="54" height="40" rx="6" />
            <path className="admin-condition-illustration-window-line" d="M162 28 H198 M162 35 H191 M162 42 H197" />
            <path className="admin-condition-illustration-focus" d="M113 27 C128 27 132 27 153 27" />
            <circle className="admin-condition-illustration-focus-dot" cx="113" cy="27" r="8" />
          </>
        ) : null}
      </svg>
    </div>
  );
}

function ProjectPersonAvatar({ person, className }: { person: SessionPerson; className: string }) {
  return (
    <span className={className} style={{ backgroundColor: person.color }} aria-hidden="true">
      <PresenceAvatarGlyph avatar={person.avatar} />
    </span>
  );
}

function ProjectAssignmentRow({ project, defaultCondition, onSaved }: { project: LocalSession; defaultCondition: StudyCondition; onSaved: () => void }) {
  const existing = getStudyAssignment(project.sessionId);
  const condition = existing?.condition ?? defaultCondition;

  function save(nextCondition: StudyCondition) {
    const assignment = setStudyAssignment(project.sessionId, nextCondition);
    if (!assignment) return;
    toast.success(`${project.title} now uses ${getStudyEnvironment(nextCondition).label}`);
    onSaved();
  }

  return (
    <article className="admin-project-row">
      <div className="admin-assignment-session">
        <div className="admin-session-preview" aria-hidden="true"><span /><span /><span /></div>
        <div>
          <strong>{project.title}</strong>
          <span>{project.nodeCount} nodes · {project.edgeCount} arrows</span>
        </div>
      </div>
      <div className="admin-project-creator">
        <span className="admin-project-detail-label">Created by</span>
        {project.createdBy ? (
          <div className="admin-project-creator-person">
            <ProjectPersonAvatar person={project.createdBy} className="admin-project-creator-avatar" />
            <span>
              <strong>{project.createdBy.name}</strong>
              <small>{project.createdBy.email ?? "Email unavailable"}</small>
            </span>
          </div>
        ) : <span className="admin-project-detail-empty">Not recorded</span>}
      </div>
      <div className="admin-project-members" aria-label={project.members?.length ? `Project members: ${project.members.map((member) => member.name).join(", ")}` : "Project members not recorded"}>
        <span className="admin-project-detail-label">Members</span>
        <div className="admin-project-member-stack">
          {(project.members?.length ? project.members : project.createdBy ? [project.createdBy] : []).map((member, index) => (
            <ProjectPersonAvatar key={`${member.id}-${index}`} person={member} className="admin-project-member-avatar" />
          ))}
        </div>
      </div>
      <ConditionButtons value={condition} onChange={save} ariaLabel={`Study condition for ${project.title}`} />
      <div className="admin-assignment-meta">
        <Badge tone={environmentTone(condition)}>{existing ? "Project condition" : "Default"}</Badge>
        <span>{existing ? `Updated ${formatUpdatedAt(existing.updatedAt)}` : "Uses default mode"}</span>
      </div>
    </article>
  );
}

function UserRow({ index, user, onSaved }: { index: number; user: StudyUser; onSaved: () => void }) {
  const existing = getStudyUserAssignment(user.id);
  const [condition, setCondition] = useState<StudyCondition>(existing?.condition ?? DEFAULT_USER_CONDITION);

  function save(nextCondition: StudyCondition) {
    setCondition(nextCondition);
    const assignment = setStudyUserAssignment(user.id, nextCondition);
    if (!assignment) return;
    toast.success(`${user.name} now uses ${getStudyEnvironment(nextCondition).label}`);
    onSaved();
  }

  function useFallback() {
    clearStudyUserAssignment(user.id);
    setCondition(DEFAULT_USER_CONDITION);
    toast.success(`${user.name} will use the project mode, with No AI as the user default`);
    onSaved();
  }

  return (
    <TableRow>
      <TableCell className="admin-user-index">{index}</TableCell>
      <TableCell className="admin-user-identity-cell">
        <div className="admin-user-identity">
          <span className="admin-user-avatar" style={{ backgroundColor: user.color }} aria-hidden="true">
            <PresenceAvatarGlyph avatar={user.avatar} />
          </span>
          <div>
            <strong>{user.name}</strong>
            <span>{user.email}</span>
          </div>
        </div>
      </TableCell>
      <TableCell className="admin-user-last-seen"><time dateTime={user.lastSeenAt}>{formatUpdatedAt(user.lastSeenAt)}</time></TableCell>
      <TableCell className="admin-user-mode-cell">
      <ConditionButtons value={condition} onChange={save} ariaLabel={`Study condition for ${user.name}`} />
      </TableCell>
      <TableCell className="admin-user-routing-cell">
        {existing ? <Button type="button" size="sm" variant="secondary" onClick={useFallback}>Use project mode</Button> : <Badge tone="neutral">No AI default</Badge>}
      </TableCell>
    </TableRow>
  );
}

export function AdminConsole() {
  const [projects, setProjects] = useState<LocalSession[]>([]);
  const [users, setUsers] = useState<StudyUser[]>([]);
  const [defaultCondition, setDefaultCondition] = useState<StudyCondition>("no_ai");

  function refresh() {
    setProjects(listLocalSessions());
    setUsers(listStudyUsers());
    setDefaultCondition(getDefaultStudyCondition());
  }

  useEffect(() => {
    const frame = window.requestAnimationFrame(refresh);
    const handleStorage = () => refresh();
    window.addEventListener("storage", handleStorage);
    window.addEventListener("utc2704:study-config-changed", handleStorage);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("utc2704:study-config-changed", handleStorage);
    };
  }, []);

  const counts: Record<StudyCondition, number> = { no_ai: 0, external_ai: 0, integrated_ai: 0 };
  for (const assignment of listStudyAssignments()) counts[assignment.condition] += 1;
  const userCounts: Record<StudyCondition, number> = { no_ai: 0, external_ai: 0, integrated_ai: 0 };
  for (const assignment of listStudyUserAssignments()) userCounts[assignment.condition] += 1;

  function changeDefault(condition: StudyCondition) {
    setDefaultStudyCondition(condition);
    setDefaultCondition(condition);
    toast.success(`New projects will use ${getStudyEnvironment(condition).label}`);
  }

  return (
    <div className="studio-shell admin-shell">
      <SiteNav studio />
      <main id="main-content" className="admin-page">
        <div className="admin-page-tabs"><AdminTabs active="admin" /></div>
        <section className="admin-hero" aria-labelledby="admin-page-title">
          <div>
            <div className="eyebrow"><span className="eyebrow-dot" />Study administration</div>
            <h1 id="admin-page-title">Project study conditions</h1>
            <p>Assign the AI access level for each project in this pilot.</p>
          </div>
        </section>

        <aside className="admin-prototype-note" role="note">
          <span><strong>Local prototype.</strong> Settings are stored on this device and are visible only to the signed-in admin here.</span>
        </aside>

        <section className="admin-section admin-project-section" aria-labelledby="projects-title">
          <div className="admin-section-heading">
            <div>
              <span className="eyebrow">Projects</span>
              <h2 id="projects-title">Assign a condition</h2>
            </div>
            <div className="admin-counts" aria-label="Project assignment counts">
              {STUDY_ENVIRONMENTS.map((environment) => <span key={environment.id}><strong>{counts[environment.id]}</strong>{environment.label}</span>)}
            </div>
          </div>

          <div className="admin-default-row">
            <div>
              <strong>Default for new projects</strong>
              <span>Existing project choices stay unchanged.</span>
            </div>
            <ConditionButtons value={defaultCondition} onChange={changeDefault} ariaLabel="Default study condition for new projects" />
          </div>

            <div className="admin-mode-legend" aria-label="Available study conditions">
            {STUDY_ENVIRONMENTS.map((environment) => (
              <div key={environment.id} className="admin-mode-legend-item">
                <ConditionIllustration condition={environment.id} />
                <strong>{environment.label}</strong>
                <p>{environment.description}</p>
              </div>
            ))}
          </div>

          {projects.length ? (
            <div className="admin-assignment-list">
              {projects.map((project) => <ProjectAssignmentRow key={`${project.sessionId}-${defaultCondition}-${getStudyAssignment(project.sessionId)?.updatedAt ?? "default"}`} project={project} defaultCondition={defaultCondition} onSaved={refresh} />)}
            </div>
          ) : (
            <div className="admin-empty-state">
              <strong>No projects yet</strong>
              <p>Create a project from the Studio entry page, then return here to assign its study condition.</p>
              <Button asChild variant="dark" size="sm"><Link href="/studio">Open projects</Link></Button>
            </div>
          )}
        </section>

        <section className="admin-section" aria-labelledby="users-title">
          <div className="admin-section-heading">
            <div>
              <span className="eyebrow">Users</span>
              <h2 id="users-title">User overrides</h2>
            </div>
            <div className="admin-counts" aria-label="User assignment counts">
              {STUDY_ENVIRONMENTS.map((environment) => <span key={environment.id}><strong>{userCounts[environment.id]}</strong>{environment.label}</span>)}
            </div>
          </div>
          <p className="admin-section-intro">Users start with No AI. Assign another condition only for a specific test; explicit project assignments still apply where they are set.</p>
          {users.length ? (
            <div className="admin-user-table-wrap">
              <Table className="admin-user-table">
                <TableHeader>
                  <TableRow>
                    <TableHead className="admin-user-index-heading">#</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Last seen</TableHead>
                    <TableHead>Condition</TableHead>
                    <TableHead className="admin-table-action-heading"><span className="sr-only">Routing</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((user, index) => <UserRow key={`${user.id}-${getStudyUserAssignment(user.id)?.updatedAt ?? "fallback"}`} index={index + 1} user={user} onSaved={refresh} />)}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="admin-empty-state">
              <strong>No known users yet</strong>
              <p>Users appear here after they sign in on this device. A production directory would make this cross-device.</p>
            </div>
          )}
        </section>
      </main>
      <footer className="site-footer studio-dashboard-footer">
        <span>Study administration · Nodal</span>
        <span>Conditions are kept consistent and inspectable</span>
      </footer>
    </div>
  );
}
