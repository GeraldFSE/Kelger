"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { StudioSession } from "@/components/studio/studio-session";
import { loadCloudProject, type CloudProject } from "@/lib/cloud-projects";
import { useAuth } from "@/app/providers";

export function CloudStudio({ sessionId, sharedAccess }: { sessionId: string; sharedAccess: boolean }) {
  const { backendEnabled } = useAuth();
  const [project, setProject] = useState<CloudProject | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!backendEnabled) return;
    let active = true;
    void loadCloudProject(sessionId).then((value) => { if (active) setProject(value); }).catch(() => { if (active) setError("This cloud project does not exist or you do not have access. Local-only projects must be imported into a new cloud project."); });
    return () => { active = false; };
  }, [backendEnabled, sessionId]);
  if (!backendEnabled) return <StudioSession sessionId={sessionId} sharedAccess={sharedAccess} />;
  if (!project) return <main className="p-8" role="status"><p>{error || "Loading saved project…"}</p>{error ? <Link className="underline" href="/studio">Back to projects</Link> : null}</main>;
  return <StudioSession sessionId={sessionId} sharedAccess={project.privacy === "shared"} cloudProject={project} />;
}
