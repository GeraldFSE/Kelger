"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { StudioSession } from "@/components/studio/studio-session";
import { loadCloudProject, type CloudProject } from "@/lib/cloud-projects";

export function CloudStudio({ sessionId }: { sessionId: string }) {
  const [project, setProject] = useState<CloudProject | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void loadCloudProject(sessionId).then((value) => { if (active) setProject(value); }).catch(() => { if (active) setError("This project does not exist or you do not have access."); });
    return () => { active = false; };
  }, [sessionId]);
  if (!project) return <main className="p-8" role="status"><p>{error || "Loading saved project…"}</p>{error ? <Link className="underline" href="/studio">Back to projects</Link> : null}</main>;
  return <StudioSession sessionId={sessionId} sharedAccess={project.privacy === "shared"} cloudProject={project} />;
}
