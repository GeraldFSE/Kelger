"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { StudioSession } from "@/components/studio/studio-session";
import { loadCloudProject, type CloudProject } from "@/lib/cloud-projects";
import { useAuth } from "@/app/providers";
import { rememberRecentProject } from "@/lib/recent-projects";

export function CloudStudio({ sessionId }: { sessionId: string }) {
  const { user } = useAuth();
  const [project, setProject] = useState<CloudProject | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void loadCloudProject(sessionId).then((value) => { if (active) { setProject(value); if (user?.id) rememberRecentProject(user.id, sessionId); } }).catch(() => { if (active) setError("This project does not exist or you do not have access."); });
    return () => { active = false; };
  }, [sessionId, user?.id]);
  if (!project) return <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center" role="status"><p>{error || "Loading saved project…"}</p>{error ? <Link className="underline" href="/studio">Back to projects</Link> : null}</main>;
  return <StudioSession sessionId={sessionId} cloudProject={project} />;
}
