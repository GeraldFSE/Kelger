"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/app/providers";
import { cloudRpc } from "@/lib/cloud-projects";
export function useAdminAccess() {
  const { user, backendEnabled } = useAuth();
  const [adminId, setAdminId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    if (user && backendEnabled) void cloudRpc<{ is_admin: boolean }>("studio_identity").then((identity) => {
      if (active) setAdminId(identity.is_admin ? user.id : null);
    }).catch(() => { if (active) setAdminId(null); });
    return () => { active = false; };
  }, [user, backendEnabled]);
  return Boolean(backendEnabled && user && adminId === user.id);
}
