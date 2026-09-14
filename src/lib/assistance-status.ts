"use client";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/app/providers";
import { cloudRpc, watchCloud } from "@/lib/cloud-projects";

export type AssistanceStatus = { enabled: boolean; updatedAt: string };
export function useAssistanceStatus() {
  const { backendEnabled, user } = useAuth();
  const [status, setStatus] = useState<AssistanceStatus | null>(null);
  const [error, setError] = useState("");
  const [live, setLive] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => setRefreshKey(key => key + 1), []);
  useEffect(() => {
    if (!backendEnabled || !user) return;
    let active = true;
    let version = 0;
    const read = async () => {
      const current = ++version;
      try {
        const result = await cloudRpc<AssistanceStatus>("studio_assistance_status");
        if (typeof result?.enabled !== "boolean") throw new Error("Invalid status");
        if (active && current === version) { setStatus(result); setError(""); }
      } catch { if (active && current === version) { setStatus(null); setError("Assistance availability could not be checked. Retry when connected."); } }
    };
    void read();
    const stop = watchCloud("nodal:assistance", "assistance_changed", () => void read(), setLive);
    return () => { active = false; stop(); };
  }, [backendEnabled, user?.id, refreshKey, user]);
  return { enabled: !backendEnabled || (!!user && !error && status?.enabled === true), paused: status?.enabled === false, checking: backendEnabled && !status && !error, status, error, live, refresh };
}
