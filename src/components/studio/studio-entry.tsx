"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "@bprogress/next/app";
import { toast } from "sonner";

import { useAuth } from "@/app/providers";
import { useAdminAccess } from "@/lib/admin-access";
import { CloudProjectList } from "@/components/studio/cloud-project-list";
import { createCloudProject } from "@/lib/cloud-projects";
import { SiteNav } from "@/components/site-nav";
import { Button } from "@/components/ui/button";
import { DEFAULT_MODEL_SETTINGS, toModelSettingsDraft, validateModelSettings, type ModelSettingsDraft, type ModelSettingsField } from "@/lib/model-settings";
import { TimeBoundsFields } from "@/components/studio/time-bounds-fields";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { writeLocalModelSettings } from "@/lib/session-registry";

function createProjectId() {
  const token = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  return token;
}

export function StudioEntry() {
  const { user } = useAuth();
  const isAdmin = useAdminAccess();
  const [creating, setCreating] = useState(false);
  const router = useRouter();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [projectTitle, setProjectTitle] = useState("");
  const [projectTitleError, setProjectTitleError] = useState("");
  const [settingsDraft, setSettingsDraft] = useState<ModelSettingsDraft>(() => toModelSettingsDraft(DEFAULT_MODEL_SETTINGS));
  const [settingsErrors, setSettingsErrors] = useState<Partial<Record<ModelSettingsField, string>>>({});

  function updateSetting(field: ModelSettingsField, value: string) {
    setSettingsDraft((current) => ({ ...current, [field]: value }));
    if (settingsErrors[field]) setSettingsErrors((current) => ({ ...current, [field]: undefined }));
  }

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
    setCreating(true);
    try {
      const { settingsSaved } = await createCloudProject(sessionId, title, modelSettings);
      if (!settingsSaved) toast.warning("Time bounds are saved on this device only until the backend is updated.");
      router.push("/studio/" + sessionId);
    } catch (error) { setProjectTitleError(error instanceof Error ? error.message : "Could not create project."); }
    finally { setCreating(false); }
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
          </div>
          {user ? <CloudProjectList ownerId={user.id} onCreate={openCreateProject} /> : null}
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
            <TimeBoundsFields draft={settingsDraft} errors={settingsErrors} onChange={updateSetting} />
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
        <span>Kelger · Systems Thinking education</span>
        {isAdmin ? <span className="studio-dashboard-footer-links"><Link href="/admin">Admin console</Link></span> : null}
      </footer>
    </div>
  );
}
