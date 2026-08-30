"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { useAuth } from "@/app/providers";
import { AccountTabs, AnalyticsBar, AnalyticsMetric, AnalyticsPanel } from "@/components/analytics/analytics-ui";
import { BrandMark } from "@/components/brand-mark";
import { listLocalSessions, type LocalSession } from "@/lib/session-registry";
import { buildModelAnalytics, formatAnalyticsDate } from "@/lib/analytics";

export function AccountAnalytics() {
  const { user } = useAuth();
  const [projects, setProjects] = useState<LocalSession[]>([]);

  useEffect(() => {
    const refresh = () => setProjects(listLocalSessions());
    const frame = window.requestAnimationFrame(refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const analytics = buildModelAnalytics(projects);
  const nodeTotal = Object.values(analytics.nodesByKind).reduce((total, count) => total + count, 0);
  const elementTotal = nodeTotal + analytics.arrows;
  const activityHeading = user?.name?.trim() ? `${user.name.trim()}'s activity` : "Your activity";

  return (
    <main className="account-shell analytics-shell">
      <header className="account-header">
        <Link className="brand-lockup" href="/studio" aria-label="Back to projects">
          <span className="brand-mark" aria-hidden="true"><BrandMark /></span>
          <span className="brand-kicker">NODAL</span>
        </Link>
        <div className="account-header-links">
          <AccountTabs active="analytics" />
          <Link className="nav-text-link" href="/studio">Projects</Link>
        </div>
      </header>

      <section className="analytics-main" id="main-content">
        <div className="analytics-heading">
          <p className="eyebrow">Account analytics</p>
          <h1>{activityHeading}</h1>
          <p>A quiet summary of the projects and models available on this device.</p>
        </div>

        <div className="analytics-metric-grid">
          <AnalyticsMetric label="Projects" value={analytics.projects} detail="Available here" />
          <AnalyticsMetric label="Elements" value={elementTotal} detail={`${analytics.nodes} nodes · ${analytics.arrows} arrows`} />
          <AnalyticsMetric label="Changes" value={analytics.changes} detail="Saved model revisions" />
          <AnalyticsMetric label="Shared" value={analytics.sharedProjects} detail={`${analytics.privateProjects} private`} />
        </div>

        <div className="analytics-grid">
          <AnalyticsPanel eyebrow="Model shape" title="Elements on your canvas">
            <div className="analytics-bars">
              <AnalyticsBar label="Variables" value={analytics.nodesByKind.variable} total={Math.max(1, nodeTotal)} detail="Causal factors" />
              <AnalyticsBar label="Stocks" value={analytics.nodesByKind.stock} total={Math.max(1, nodeTotal)} detail="Accumulations" />
              <AnalyticsBar label="Flows" value={analytics.nodesByKind.flow} total={Math.max(1, nodeTotal)} detail="Rates" />
              <AnalyticsBar label="Loops" value={analytics.nodesByKind.loop} total={Math.max(1, nodeTotal)} detail="Feedback markers" />
            </div>
          </AnalyticsPanel>

          <AnalyticsPanel eyebrow="Projects" title="Recent activity">
            {projects.length ? (
              <div className="analytics-project-list">
                {projects.slice(0, 5).map((project) => (
                  <Link className="analytics-project-row" key={project.sessionId} href={`/studio/${project.sessionId}`}>
                    <span><strong>{project.title}</strong><small>{project.nodeCount} nodes · {project.edgeCount} arrows</small></span>
                    <time dateTime={project.updatedAt}>{formatAnalyticsDate(project.updatedAt)}</time>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="analytics-empty"><strong>No project activity yet</strong><span>Create a project to start building a model.</span></div>
            )}
          </AnalyticsPanel>
        </div>

        <p className="analytics-note">Offline summary only. No activity is sent anywhere from this view.</p>
      </section>
    </main>
  );
}
