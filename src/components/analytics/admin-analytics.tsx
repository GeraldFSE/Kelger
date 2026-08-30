"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { AdminTabs, AnalyticsBar, AnalyticsMetric, AnalyticsPanel } from "@/components/analytics/analytics-ui";
import { SiteNav } from "@/components/site-nav";
import { listLocalSessions, type LocalSession } from "@/lib/session-registry";
import { buildAdminAnalytics, formatAnalyticsDate } from "@/lib/analytics";
import { getDefaultStudyCondition, getStudyAssignment, getStudyEnvironment, listStudyAssignments, listStudyUserAssignments, listStudyUsers, type StudyCondition } from "@/lib/study-environments";

export function AdminAnalytics() {
  const [projects, setProjects] = useState<LocalSession[]>([]);
  const [users, setUsers] = useState<{ id: string }[]>([]);
  const [defaultCondition, setDefaultCondition] = useState<StudyCondition>("conventional");

  useEffect(() => {
    const refresh = () => {
      setProjects(listLocalSessions());
      setUsers(listStudyUsers());
      setDefaultCondition(getDefaultStudyCondition());
    };
    const frame = window.requestAnimationFrame(refresh);
    window.addEventListener("storage", refresh);
    window.addEventListener("utc2704:study-config-changed", refresh);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("utc2704:study-config-changed", refresh);
    };
  }, []);

  const analytics = buildAdminAnalytics(projects, users, listStudyUserAssignments(), listStudyAssignments(), defaultCondition);
  const explicitUserTotal = Object.values(analytics.userModes).reduce((total, count) => total + count, 0);
  const explicitProjectTotal = Object.values(analytics.projectModes).reduce((total, count) => total + count, 0);

  return (
    <div className="studio-shell admin-shell analytics-shell">
      <SiteNav studio />
      <main id="main-content" className="admin-page analytics-admin-page">
        <div className="admin-page-tabs"><AdminTabs active="analytics" /></div>
        <section className="admin-hero" aria-labelledby="admin-analytics-title">
          <div>
            <div className="eyebrow"><span className="eyebrow-dot" />Study analytics</div>
            <h1 id="admin-analytics-title">A compact view of the study</h1>
            <p>Monitor participation, routing, and model readiness without turning the research console into a reporting system.</p>
          </div>
        </section>

        <div className="analytics-metric-grid analytics-metric-grid--admin">
          <AnalyticsMetric label="Users" value={analytics.users} detail={`${analytics.assignedUsers} explicitly assigned`} />
          <AnalyticsMetric label="Projects" value={analytics.projects} detail={`${analytics.sharedProjects} shared · ${analytics.privateProjects} private`} />
          <AnalyticsMetric label="Elements" value={analytics.nodes + analytics.arrows} detail={`${analytics.nodes} nodes · ${analytics.arrows} arrows`} />
          <AnalyticsMetric label="Changes" value={analytics.changes} detail="Saved model revisions" />
        </div>

        <div className="analytics-grid">
          <AnalyticsPanel eyebrow="Routing" title="Support modes">
            <div className="analytics-bars">
              {(["conventional", "reactive", "autonomous"] as StudyCondition[]).map((condition) => (
                <AnalyticsBar key={condition} label={getStudyEnvironment(condition).label} value={analytics.userModes[condition]} total={Math.max(1, explicitUserTotal)} detail={`${analytics.projectModes[condition]} project assignments`} />
              ))}
            </div>
            <div className="analytics-inline-note"><strong>{analytics.unassignedUsers}</strong> users use the project/default fallback · default is <strong>{getStudyEnvironment(defaultCondition).label}</strong></div>
          </AnalyticsPanel>

          <AnalyticsPanel eyebrow="Model readiness" title="Stock-and-flow coverage">
            <div className="analytics-bars">
              <AnalyticsBar label="Has a stock" value={analytics.projectsWithStocks} total={Math.max(1, analytics.projects)} detail="Projects with an accumulation" />
              <AnalyticsBar label="Has a flow" value={analytics.projectsWithFlows} total={Math.max(1, analytics.projects)} detail="Projects with a rate" />
              <AnalyticsBar label="Stock–flow link" value={analytics.projectsWithStockFlowLinks} total={Math.max(1, analytics.projects)} detail="Projects ready to simulate" />
              <AnalyticsBar label="Empty" value={analytics.emptyProjects} total={Math.max(1, analytics.projects)} detail="Projects with no nodes" />
            </div>
          </AnalyticsPanel>
        </div>

        <AnalyticsPanel eyebrow="Recent projects" title="Latest model activity">
          {projects.length ? (
            <div className="analytics-project-list analytics-project-list--admin">
              {projects.slice(0, 8).map((project) => {
                const assignment = getStudyAssignment(project.sessionId);
                const mode = assignment?.condition ?? defaultCondition;
                return (
                  <Link className="analytics-project-row" key={project.sessionId} href={`/studio/${project.sessionId}`}>
                    <span><strong>{project.title}</strong><small>{project.nodeCount} nodes · {project.edgeCount} arrows · {assignment ? "Project assignment" : "Default mode"}</small></span>
                    <span className="analytics-project-mode">{getStudyEnvironment(mode).label}</span>
                    <time dateTime={project.updatedAt}>{formatAnalyticsDate(project.updatedAt)}</time>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="analytics-empty"><strong>No projects recorded yet</strong><span>Project activity will appear here once learners start modelling.</span></div>
          )}
        </AnalyticsPanel>

        <p className="analytics-note">Local prototype summary. Cross-device analytics, consented traces, and facilitator permissions belong in the InsForge-backed research layer.</p>
      </main>
    </div>
  );
}
