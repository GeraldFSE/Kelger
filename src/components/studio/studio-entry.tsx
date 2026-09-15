"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "@bprogress/next/app";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/app/providers";
import { useAdminAccess } from "@/lib/admin-access";
import { CloudProjectList } from "@/components/studio/cloud-project-list";
import { createCloudProject } from "@/lib/cloud-projects";
import { SiteNav } from "@/components/site-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DEFAULT_MODEL_SETTINGS, TIME_STEP_OPTIONS, TIME_UNITS, toModelSettingsDraft, validateModelSettings, type ModelSettingsDraft, type ModelSettingsField } from "@/lib/model-settings";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import type { GraphNode } from "@/lib/demo-model";
import { deleteLocalSession, listLocalSessions, rememberLocalSession, setLocalSessionPrivacy, writeLocalModelSettings, type LocalSession } from "@/lib/session-registry";

function createProjectId() {
  const token = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  return token;
}

function formatUpdatedAt(updatedAt: string) {
  const timestamp = Date.parse(updatedAt);
  if (!Number.isFinite(timestamp) || timestamp === 0) return "Not saved yet";
  const age = Math.max(0, Date.now() - timestamp);
  if (age < 60_000) return "Just now";
  if (age < 3_600_000) return Math.floor(age / 60_000) + "m ago";
  if (age < 86_400_000) return Math.floor(age / 3_600_000) + "h ago";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(timestamp);
}

function displayLabel(label: string) {
  const firstLine = label.split(/\r?\n/)[0].trim();
  return firstLine.length > 20 ? firstLine.slice(0, 19) + "…" : firstLine;
}

const previewSlots = [
  { x: 118, y: 74 },
  { x: 320, y: 58 },
  { x: 522, y: 74 },
  { x: 204, y: 190 },
  { x: 436, y: 190 },
];

const previewSilhouettes = [
  { x: 58, y: 43, width: 44, height: 8 },
  { x: 582, y: 43, width: 36, height: 8 },
  { x: 64, y: 215, width: 55, height: 8 },
  { x: 578, y: 214, width: 46, height: 8 },
];

function SessionGraphPreview({ session }: { session: LocalSession }) {
  const previewNodes = session.nodes.slice(0, 5);
  const silhouetteCount = Math.min(session.nodes.length - previewNodes.length, previewSilhouettes.length);
  const previewEdges = session.edges.filter((edge) => previewNodes.some((node) => node.id === edge.from) && previewNodes.some((node) => node.id === edge.to)).slice(0, 24);
  const viewWidth = 640;
  const viewHeight = 264;

  if (!previewNodes.length) {
    return (
      <div className="session-preview session-preview--empty" aria-hidden="true">
        <span className="session-preview-empty-label">Blank canvas</span>
      </div>
    );
  }

  const markerId = "preview-arrow-" + session.sessionId.replace(/[^a-z0-9]/gi, "");
  const nodePositions = new Map(previewNodes.map((node, index) => [node.id, previewSlots[index]]));

  return (
    <div className="session-preview" aria-hidden="true">
      <svg viewBox={"0 0 " + viewWidth + " " + viewHeight} focusable="false">
        <defs>
          <marker id={markerId} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
            <path d="M0 0L7 3.5L0 7Z" fill="#a6a6a6" />
          </marker>
        </defs>
        {previewEdges.map((edge) => {
          const from = nodePositions.get(edge.from);
          const to = nodePositions.get(edge.to);
          if (!from || !to) return null;
          const curve = Math.max(12, Math.min(42, Math.abs(to.x - from.x) * 0.22));
          const controlX = (from.x + to.x) / 2;
          const controlY = (from.y + to.y) / 2 - (from.y <= to.y ? curve : -curve);
          return <path key={edge.id} className="session-preview-edge" d={"M " + from.x + " " + from.y + " Q " + controlX + " " + controlY + " " + to.x + " " + to.y} markerEnd={"url(#" + markerId + ")"} />;
        })}
        {previewSilhouettes.slice(0, silhouetteCount).map((silhouette, index) => (
          <rect key={`silhouette-${index}`} className="session-preview-node session-preview-node--silhouette" x={silhouette.x - silhouette.width / 2} y={silhouette.y - silhouette.height / 2} width={silhouette.width} height={silhouette.height} rx={silhouette.height / 2} />
        ))}
        {previewNodes.map((node) => {
          const point = nodePositions.get(node.id);
          if (!point) return null;
          const width = Math.max(68, Math.min(138, displayLabel(node.label).length * 6.2 + 28));
          const height = node.kind === "stock" ? 42 : 34;
          return (
            <g key={node.id} transform={"translate(" + (point.x - width / 2) + " " + (point.y - height / 2) + ")"}>
              <rect className={"session-preview-node session-preview-node--" + node.kind} width={width} height={height} rx={node.kind === "variable" ? height / 2 : 8} />
              <text x={width / 2} y={node.kind === "stock" ? 18 : height / 2 + 4} textAnchor="middle">{displayLabel(node.label)}</text>
              {node.kind === "stock" ? <text className="session-preview-node-type" x={width / 2} y={33} textAnchor="middle">STOCK</text> : null}
            </g>
          );
        })}
      </svg>
      {session.nodes.length > previewNodes.length ? <span className="session-preview-overflow">+{session.nodes.length - previewNodes.length} more</span> : null}
    </div>
  );
}

function SessionCard({ session, onPrivacyChange, onDelete }: { session: LocalSession; onPrivacyChange: (sessionId: string, privacy: LocalSession["privacy"]) => void; onDelete: (sessionId: string, title: string) => void }) {
  const sessionPath = "/studio/" + session.sessionId + (session.privacy === "shared" ? "?access=shared" : "");
  const isShared = session.privacy === "shared";

  return (
    <article className="session-card">
      <Link className="session-card-preview-link" href={sessionPath} aria-label={"Open " + session.title}>
        <SessionGraphPreview session={session} />
      </Link>
      <div className="session-card-body">
        <div className="session-card-heading">
          <div className="session-card-title-wrap">
            <h3>{session.title}</h3>
            <span className="session-card-id">{session.sessionId.replace(/^session-/, "").toUpperCase()}</span>
          </div>
          <div className="session-card-heading-actions">
            <Badge className="session-card-privacy project-badge" tone="neutral">
              {isShared ? "Shared" : "Private"}
            </Badge>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="session-card-more" aria-label={`More options for ${session.title}`}>
                  <MoreHorizontal size={16} strokeWidth={1.8} aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" aria-label={`${session.title} options`}>
                <DropdownMenuItem asChild>
                  <Link href={sessionPath}>Open project</Link>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onPrivacyChange(session.sessionId, isShared ? "private" : "shared")}>
                  {isShared ? "Make private" : "Share link"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="is-danger" onSelect={() => onDelete(session.sessionId, session.title)}>
                  Delete project
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <p className="session-card-creator">
          {session.createdBy?.name?.trim() ? <>Created by <span>{session.createdBy.name}</span></> : "Creator not recorded"}
        </p>
        <div className="session-card-meta">
          <span>{session.nodeCount} {session.nodeCount === 1 ? "node" : "nodes"}</span>
          <span className="session-card-meta-dot" />
          <span>{session.edgeCount} {session.edgeCount === 1 ? "arrow" : "arrows"}</span>
          <span className="session-card-meta-updated">{formatUpdatedAt(session.updatedAt)}</span>
        </div>
        <div className="session-card-actions">
          <Button asChild variant="dark" size="sm">
            <Link href={sessionPath}>Open project</Link>
          </Button>
        </div>
      </div>
    </article>
  );
}

export function StudioEntry() {
  const { user, backendEnabled } = useAuth();
  const isAdmin = useAdminAccess();
  const [creating, setCreating] = useState(false);
  const router = useRouter();
  const [sessions, setSessions] = useState<LocalSession[]>([]);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [projectTitle, setProjectTitle] = useState("");
  const [projectTitleError, setProjectTitleError] = useState("");
  const [settingsDraft, setSettingsDraft] = useState<ModelSettingsDraft>(() => toModelSettingsDraft(DEFAULT_MODEL_SETTINGS));
  const [settingsErrors, setSettingsErrors] = useState<Partial<Record<ModelSettingsField, string>>>({});

  function updateSetting(field: ModelSettingsField, value: string) {
    setSettingsDraft((current) => ({ ...current, [field]: value }));
    if (settingsErrors[field]) setSettingsErrors((current) => ({ ...current, [field]: undefined }));
  }

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setSessions(listLocalSessions()));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  function openCreateProject() {
    setProjectTitle("");
    setProjectTitleError("");
    setSettingsDraft(toModelSettingsDraft(DEFAULT_MODEL_SETTINGS));
    setSettingsErrors({});
    setIsCreateOpen(true);
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = projectTitle.trim();
    if (!title) {
      setProjectTitleError("Enter a project name.");
      return;
    }
    if (title.length > 80) {
      setProjectTitleError("Keep the project name under 80 characters.");
      return;
    }
    const validation = validateModelSettings(settingsDraft);
    if (!validation.ok) {
      setSettingsErrors(validation.errors);
      return;
    }
    const modelSettings = validation.settings;

    const sessionId = createProjectId();
    // The device copy is written first so the editor reads the chosen time bounds even if the cloud save lags or fails.
    writeLocalModelSettings(sessionId, modelSettings);
    if (backendEnabled) {
      setCreating(true);
      try {
        const { settingsSaved } = await createCloudProject(sessionId, title, modelSettings);
        if (!settingsSaved) toast.warning("Time bounds are saved on this device only until the backend is updated.");
        router.push("/studio/" + sessionId);
      } catch (error) { setProjectTitleError(error instanceof Error ? error.message : "Could not create project."); }
      finally { setCreating(false); }
      return;
    }
    const creator = user ? { id: user.id, name: user.name, email: user.email, avatar: user.avatar, color: user.color } : undefined;
    rememberLocalSession({ sessionId, title, ...(creator ? { createdBy: creator, members: [creator] } : {}) });
    setSessions(listLocalSessions());
    setIsCreateOpen(false);
    router.push("/studio/" + sessionId);
  }

  function changePrivacy(sessionId: string, privacy: LocalSession["privacy"]) {
    setLocalSessionPrivacy(sessionId, privacy);
    setSessions(listLocalSessions());
    toast.success(privacy === "private" ? "Project is private" : "Project is shared by link");
  }

  function deleteProject(sessionId: string, title: string) {
    if (!window.confirm(`Delete “${title}”? This removes the project from this device.`)) return;
    deleteLocalSession(sessionId);
    setSessions(listLocalSessions());
    toast.success("Project deleted");
  }

  return (
    <div className="studio-shell studio-dashboard-shell">
      <SiteNav studio />
      <main id="main-content" className="studio-dashboard">
        <section className="studio-dashboard-hero" aria-labelledby="studio-dashboard-title">
          <div>
            <h1 id="studio-dashboard-title">Your projects</h1>
            <p>Create a project to start a model, or open one from your project list.</p>
          </div>
          <div className="studio-dashboard-hero-actions">
            <Button className="studio-create-button" size="sm" variant="dark" onClick={openCreateProject}>
              Create project
            </Button>
          </div>
        </section>

        <section className="studio-session-library" aria-labelledby="session-library-title">
          <div className="studio-session-library-heading">
            <div>
              <h2 id="session-library-title">Recent projects</h2>
            </div>
            {!backendEnabled && sessions.length ? <span className="studio-session-library-note">Stored on this device</span> : null}
          </div>
          {backendEnabled && user ? <CloudProjectList ownerId={user.id} onCreate={openCreateProject} /> : sessions.length ? (
            <div className="session-card-grid">
              {sessions.map((session) => <SessionCard key={session.sessionId} session={session} onPrivacyChange={changePrivacy} onDelete={deleteProject} />)}
            </div>
          ) : (
            <div className="studio-session-empty">
              <div className="studio-session-empty-art"><span /><span /><span /></div>
              <h3>Your first model starts here</h3>
              <p>Create a project above. It will appear here with a live preview as soon as you begin.</p>
            </div>
          )}
        </section>
      </main>
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent aria-describedby="create-project-description">
          <DialogHeader>
            <DialogTitle>Create project</DialogTitle>
            <DialogDescription id="create-project-description">
              Give your model a short name. You can rename it later from the editor.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={createProject} noValidate>
            <div className="dialog-field">
              <label htmlFor="project-name">Project name</label>
              <Input
                id="project-name"
                value={projectTitle}
                onChange={(event) => {
                  setProjectTitle(event.target.value);
                  if (projectTitleError) setProjectTitleError("");
                }}
                placeholder="e.g. Household energy model"
                maxLength={80}
                autoFocus
                aria-invalid={Boolean(projectTitleError)}
                aria-describedby={projectTitleError ? "project-name-error" : "project-name-help"}
              />
              {projectTitleError ? <p className="dialog-field-error" id="project-name-error" role="alert">{projectTitleError}</p> : <span className="dialog-field-help" id="project-name-help">Up to 80 characters.</span>}
            </div>
            <fieldset className="dialog-fieldset">
              <legend>Time bounds</legend>
              <div className="dialog-field">
                <label htmlFor="project-time-unit">Units for Time</label>
                <select id="project-time-unit" className="dialog-select" value={settingsDraft.timeUnit} onChange={(event) => updateSetting("timeUnit", event.target.value)} aria-invalid={Boolean(settingsErrors.timeUnit)} aria-describedby={settingsErrors.timeUnit ? "project-time-unit-error" : undefined}>
                  {TIME_UNITS.map((unit) => <option key={unit} value={unit}>{unit.charAt(0).toUpperCase() + unit.slice(1)}</option>)}
                </select>
                {settingsErrors.timeUnit ? <p className="dialog-field-error" id="project-time-unit-error" role="alert">{settingsErrors.timeUnit}</p> : null}
              </div>
              <div className="dialog-field-row">
                <div className="dialog-field">
                  <label htmlFor="project-initial-time">INITIAL TIME</label>
                  <Input id="project-initial-time" type="number" inputMode="decimal" value={settingsDraft.initialTime} onChange={(event) => updateSetting("initialTime", event.target.value)} aria-invalid={Boolean(settingsErrors.initialTime)} aria-describedby={settingsErrors.initialTime ? "project-initial-time-error" : undefined} />
                  {settingsErrors.initialTime ? <p className="dialog-field-error" id="project-initial-time-error" role="alert">{settingsErrors.initialTime}</p> : null}
                </div>
                <div className="dialog-field">
                  <label htmlFor="project-final-time">FINAL TIME</label>
                  <Input id="project-final-time" type="number" inputMode="decimal" value={settingsDraft.finalTime} onChange={(event) => updateSetting("finalTime", event.target.value)} aria-invalid={Boolean(settingsErrors.finalTime)} aria-describedby={settingsErrors.finalTime ? "project-final-time-error" : undefined} />
                  {settingsErrors.finalTime ? <p className="dialog-field-error" id="project-final-time-error" role="alert">{settingsErrors.finalTime}</p> : null}
                </div>
                <div className="dialog-field">
                  <label htmlFor="project-time-step">TIME STEP</label>
                  <select id="project-time-step" className="dialog-select" value={settingsDraft.timeStep} onChange={(event) => updateSetting("timeStep", event.target.value)} aria-invalid={Boolean(settingsErrors.timeStep)} aria-describedby={settingsErrors.timeStep ? "project-time-step-error" : undefined}>
                    {TIME_STEP_OPTIONS.map((option) => <option key={option} value={String(option)}>{option}</option>)}
                  </select>
                  {settingsErrors.timeStep ? <p className="dialog-field-error" id="project-time-step-error" role="alert">{settingsErrors.timeStep}</p> : null}
                </div>
              </div>
              <label className="dialog-checkbox">
                <input type="checkbox" checked readOnly disabled aria-describedby="project-saveper-help" />
                <span>Save results every TIME STEP</span>
              </label>
              <span className="dialog-field-help" id="project-saveper-help">SAVEPER always equals TIME STEP, so every step of the run is kept. You can change the time bounds later from the Simulate panel.</span>
            </fieldset>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="secondary">Cancel</Button>
              </DialogClose>
              <Button type="submit" variant="dark" disabled={creating}>{creating ? "Creating…" : "Create project"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <footer className="site-footer studio-dashboard-footer">
        <span>Nodal · Systems Thinking education</span>
        {isAdmin ? <span className="studio-dashboard-footer-links"><Link href="/admin">Admin console</Link></span> : null}
      </footer>
    </div>
  );
}
