"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { AdminTabs } from "@/components/analytics/analytics-ui";
import { PresenceAvatarGlyph } from "@/components/presence-avatar";
import { SiteNav } from "@/components/site-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { clearStudyUserAssignment, getDefaultStudyCondition, getStudyAssignment, getStudyEnvironment, getStudyUserAssignment, listStudyAssignments, listStudyUserAssignments, listStudyUsers, setDefaultStudyCondition, setStudyAssignment, setStudyUserAssignment, STUDY_ENVIRONMENTS, type StudyCondition, type StudyUser } from "@/lib/study-environments";
import { listLocalSessions, type LocalSession } from "@/lib/session-registry";

function fallbackParticipantCode(projectId: string) {
  return `P-${projectId.replace(/^session-/, "").slice(0, 8).toUpperCase()}`;
}

function formatUpdatedAt(updatedAt: string) {
  const date = Date.parse(updatedAt);
  if (!Number.isFinite(date)) return "Not assigned";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

function environmentTone(condition: StudyCondition) {
  if (condition === "reactive") return "signal" as const;
  if (condition === "autonomous") return "citrus" as const;
  return "neutral" as const;
}

function EnvironmentCard({ environment, selected, onSelect }: { environment: (typeof STUDY_ENVIRONMENTS)[number]; selected: boolean; onSelect: () => void }) {
  return (
    <button type="button" className={`admin-environment-card${selected ? " is-selected" : ""}`} onClick={onSelect} aria-pressed={selected}>
      <span className="admin-environment-card-top">
        {selected ? <Badge tone="signal">Default</Badge> : null}
      </span>
      <strong>{environment.label}</strong>
      <span className="admin-environment-short">{environment.shortLabel}</span>
      <p>{environment.description}</p>
      <span className="admin-environment-test"><span>Tests</span>{environment.test}</span>
    </button>
  );
}

function AssignmentRow({ project, defaultCondition, onSaved }: { project: LocalSession; defaultCondition: StudyCondition; onSaved: () => void }) {
  const existing = getStudyAssignment(project.sessionId);
  const [participantCode, setParticipantCode] = useState(existing?.participantCode ?? fallbackParticipantCode(project.sessionId));
  const [condition, setCondition] = useState<StudyCondition>(existing?.condition ?? defaultCondition);

  function save(nextCondition = condition) {
    setCondition(nextCondition);
    const assignment = setStudyAssignment(project.sessionId, nextCondition, participantCode);
    if (!assignment) return;
    toast.success(`${assignment.participantCode} is in ${getStudyEnvironment(nextCondition).label}`);
    onSaved();
  }

  return (
    <article className="admin-assignment-row">
      <div className="admin-assignment-session">
        <div className="admin-session-preview" aria-hidden="true"><span /><span /><span /></div>
        <div>
          <strong>{project.title}</strong>
          <span>{project.sessionId.replace(/^session-/, "").toUpperCase()} · {project.nodeCount} nodes · {project.edgeCount} arrows</span>
        </div>
      </div>
      <label className="admin-participant-field">
        <span>Participant code</span>
        <Input value={participantCode} onChange={(event) => setParticipantCode(event.target.value)} onBlur={() => save()} aria-label={`Participant code for ${project.title}`} />
      </label>
      <div className="admin-condition-picker" role="group" aria-label={`Study condition for ${project.title}`}>
        {STUDY_ENVIRONMENTS.map((environment) => (
          <Button key={environment.id} type="button" size="sm" variant={condition === environment.id ? "dark" : "secondary"} onClick={() => save(environment.id)}>
            {environment.label}
          </Button>
        ))}
      </div>
      <div className="admin-assignment-meta">
        <Badge tone={environmentTone(condition)}>{getStudyEnvironment(condition).shortLabel}</Badge>
        <span>{existing ? `Updated ${formatUpdatedAt(existing.updatedAt)}` : "Using default"}</span>
      </div>
    </article>
  );
}

function UserRow({ user, defaultCondition, onSaved }: { user: StudyUser; defaultCondition: StudyCondition; onSaved: () => void }) {
  const existing = getStudyUserAssignment(user.id);
  const [participantCode, setParticipantCode] = useState(existing?.participantCode ?? fallbackParticipantCode(user.id));
  const [condition, setCondition] = useState<StudyCondition>(existing?.condition ?? defaultCondition);

  function save(nextCondition = condition) {
    setCondition(nextCondition);
    const assignment = setStudyUserAssignment(user.id, nextCondition, participantCode);
    if (!assignment) return;
    toast.success(`${user.name} is in ${getStudyEnvironment(nextCondition).label}`);
    onSaved();
  }

  function useFallback() {
    clearStudyUserAssignment(user.id);
    toast.success(`${user.name} will use the project/default mode`);
    onSaved();
  }

  return (
    <article className="admin-user-row">
      <div className="admin-user-identity">
        <span className="admin-user-avatar" style={{ backgroundColor: user.color }} aria-hidden="true">
          <PresenceAvatarGlyph avatar={user.avatar} />
        </span>
        <div>
          <strong>{user.name}</strong>
          <span>{user.email}</span>
          <small>Last seen {formatUpdatedAt(user.lastSeenAt)}</small>
        </div>
      </div>
      <label className="admin-participant-field">
        <span>Participant code</span>
        <Input value={participantCode} onChange={(event) => setParticipantCode(event.target.value)} onBlur={() => save()} aria-label={`Participant code for ${user.name}`} />
      </label>
      <div className="admin-condition-picker" role="group" aria-label={`Study condition for ${user.name}`}>
        {STUDY_ENVIRONMENTS.map((environment) => (
          <Button key={environment.id} type="button" size="sm" variant={existing && condition === environment.id ? "dark" : "secondary"} onClick={() => save(environment.id)}>
            {environment.label}
          </Button>
        ))}
        {existing ? <Button type="button" size="sm" variant="secondary" onClick={useFallback}>Use fallback</Button> : null}
      </div>
      <div className="admin-assignment-meta">
        <Badge tone={existing ? environmentTone(condition) : "neutral"}>{existing ? getStudyEnvironment(condition).shortLabel : "Fallback"}</Badge>
        <span>{existing ? `Updated ${formatUpdatedAt(existing.updatedAt)}` : "Using project/default"}</span>
      </div>
    </article>
  );
}

export function AdminConsole() {
  const [projects, setProjects] = useState<LocalSession[]>([]);
  const [users, setUsers] = useState<StudyUser[]>([]);
  const [defaultCondition, setDefaultCondition] = useState<StudyCondition>("conventional");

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

  const counts: Record<StudyCondition, number> = { conventional: 0, reactive: 0, autonomous: 0 };
  for (const assignment of listStudyAssignments()) counts[assignment.condition] += 1;
  const userCounts: Record<StudyCondition, number> = { conventional: 0, reactive: 0, autonomous: 0 };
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
            <h1 id="admin-page-title">Configure study environments</h1>
            <p>Keep the modelling task consistent while assigning different support conditions to different participants.</p>
          </div>
        </section>

        <aside className="admin-prototype-note" role="note">
          <span><strong>Local prototype controls.</strong> This browser shows signed-in users it has seen; assignments are stored on this device. Add a protected InsForge admin directory and database access rules before using this with real participants.</span>
        </aside>

        <section className="admin-section" aria-labelledby="environment-title">
          <div className="admin-section-heading">
            <div>
              <span className="eyebrow">The experiment</span>
              <h2 id="environment-title">Three ways to support the same task</h2>
            </div>
            <span className="admin-section-note">Default: {getStudyEnvironment(defaultCondition).label}</span>
          </div>
          <div className="admin-environment-grid">
            {STUDY_ENVIRONMENTS.map((environment) => <EnvironmentCard key={environment.id} environment={environment} selected={defaultCondition === environment.id} onSelect={() => changeDefault(environment.id)} />)}
          </div>
        </section>

        <section className="admin-section" aria-labelledby="users-title">
          <div className="admin-section-heading">
            <div>
              <span className="eyebrow">People</span>
              <h2 id="users-title">Users and support modes</h2>
            </div>
            <div className="admin-counts" aria-label="User assignment counts">
              {STUDY_ENVIRONMENTS.map((environment) => <span key={environment.id}><strong>{userCounts[environment.id]}</strong>{environment.label}</span>)}
            </div>
          </div>
          <p className="admin-section-intro">Assign a support mode per signed-in user. A user assignment overrides the project and default setting when that person opens a project.</p>
          {users.length ? (
            <div className="admin-user-list">
              {users.map((user) => <UserRow key={`${user.id}-${defaultCondition}-${getStudyUserAssignment(user.id)?.updatedAt ?? "default"}`} user={user} defaultCondition={defaultCondition} onSaved={refresh} />)}
            </div>
          ) : (
            <div className="admin-empty-state">
              <strong>No known users yet</strong>
              <p>Users appear here after they sign in on this device. Connect a protected InsForge user directory to manage accounts across devices.</p>
            </div>
          )}
        </section>

        <section className="admin-section" aria-labelledby="assignments-title">
          <div className="admin-section-heading">
            <div>
              <span className="eyebrow">Participant routing</span>
              <h2 id="assignments-title">Assign a condition per project</h2>
            </div>
            <div className="admin-counts" aria-label="Assignment counts">
              {STUDY_ENVIRONMENTS.map((environment) => <span key={environment.id}><strong>{counts[environment.id]}</strong>{environment.label}</span>)}
            </div>
          </div>
          <p className="admin-section-intro">Use a pseudonymous participant code, then choose the environment this project should run. The assignment appears in the project header for transparency.</p>
          {projects.length ? (
            <div className="admin-assignment-list">
              {projects.map((project) => <AssignmentRow key={`${project.sessionId}-${defaultCondition}`} project={project} defaultCondition={defaultCondition} onSaved={refresh} />)}
            </div>
          ) : (
            <div className="admin-empty-state">
              <strong>No local projects yet</strong>
              <p>Create a project from the Studio entry page, then return here to assign its environment.</p>
              <Button asChild variant="dark" size="sm"><Link href="/studio">Open Studio</Link></Button>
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
