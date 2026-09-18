"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { AdminTabs } from "@/components/analytics/analytics-ui";
import { PresenceAvatarGlyph } from "@/components/presence-avatar";
import { SiteNav } from "@/components/site-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getStudyAssignment, getStudyCondition, getStudyEnvironment, setStudyAssignment, STUDY_ENVIRONMENTS, type StudyCondition } from "@/lib/study-environments";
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

function ProjectAssignmentRow({ project, onSaved }: { project: LocalSession; onSaved: () => void }) {
  const existing = getStudyAssignment(project.sessionId);
  const condition = getStudyCondition(project.sessionId);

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
        <Badge tone={environmentTone(condition)}>{existing ? "Provisioned" : "No AI default"}</Badge>
        <span>{existing ? `Updated ${formatUpdatedAt(existing.updatedAt)}` : "No external provision"}</span>
      </div>
    </article>
  );
}

export function AdminConsole() {
  const [projects, setProjects] = useState<LocalSession[]>([]);

  function refresh() {
    setProjects(listLocalSessions());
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
  for (const project of projects) counts[getStudyCondition(project.sessionId)] += 1;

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
          <span><strong>Provisioning rule.</strong> Every user starts with No AI. External AI and Integrated AI are assigned at the project level when externally provisioned.</span>
        </aside>

        <section className="admin-section admin-project-section" aria-labelledby="projects-title">
          <div className="admin-section-heading">
            <div>
              <span className="eyebrow">Projects</span>
              <h2 id="projects-title">Provision a project</h2>
            </div>
            <div className="admin-counts" aria-label="Project assignment counts">
              {STUDY_ENVIRONMENTS.map((environment) => <span key={environment.id}><strong>{counts[environment.id]}</strong>{environment.label}</span>)}
            </div>
          </div>

          <div className="admin-default-row">
            <div>
              <strong>Participant baseline</strong>
              <span>All users start with No AI until a project is provisioned.</span>
            </div>
            <Badge tone="neutral">No AI</Badge>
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
              {projects.map((project) => <ProjectAssignmentRow key={`${project.sessionId}-${getStudyAssignment(project.sessionId)?.updatedAt ?? "no-provision"}`} project={project} onSaved={refresh} />)}
            </div>
          ) : (
            <div className="admin-empty-state">
              <strong>No projects yet</strong>
              <p>Create a project from the Studio entry page, then return here to assign its study condition.</p>
              <Button asChild variant="dark" size="sm"><Link href="/studio">Open projects</Link></Button>
            </div>
          )}
        </section>

      </main>
      <footer className="site-footer studio-dashboard-footer">
        <span>Study administration · Kelger</span>
        <span>Conditions are kept consistent and inspectable</span>
      </footer>
    </div>
  );
}
