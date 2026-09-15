"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cloudRpc } from "@/lib/cloud-projects";
import { useAssistanceStatus } from "@/lib/assistance-status";
import { ASSISTANT_FEATURE_ENABLED } from "@/lib/product-features";

export function AssistanceControl() {
  const access = useAssistanceStatus();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function change() {
    if (!access.status || saving) return;
    const enabled = !access.status.enabled;
    if (!enabled && !window.confirm("Pause AI assistance for every project? Modelling, simulation and chat history stay available. Requests already sent may still finish.")) return;
    setSaving(true); setError("");
    try { await cloudRpc("studio_set_assistance", { next_enabled: enabled }); access.refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not change assistance access."); }
    finally { setSaving(false); }
  }
  return <section aria-labelledby="assistance-access-title" className="rounded-xl border border-mist p-5 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-4"><div className="space-y-1"><h2 id="assistance-access-title">AI assistance access</h2><p role="status" className="text-sm text-ink-soft">{!ASSISTANT_FEATURE_ENABLED ? "Temporarily hidden for everyone in this release" : access.error ? "Status unavailable" : access.checking ? "Checking availability…" : access.paused ? "Paused for everyone" : "Available to everyone"}</p></div>
      <Button variant={access.paused ? "dark" : "secondary"} disabled={!ASSISTANT_FEATURE_ENABLED || saving || access.checking || !!access.error || !access.status} onClick={() => void change()}>{saving ? "Saving…" : access.paused ? "Resume assistance" : "Pause assistance"}</Button>
    </div>
    <p className="text-sm text-ink-soft">Once the assistant is released, every user gets access by default. This global pause stops new requests when API limits or costs become a concern; it does not assign study groups or delete saved chats. The release switch must be enabled before assistance can resume.</p>
    {access.status ? <p className="text-xs font-mono text-ink-soft">Updated {new Date(access.status.updatedAt).toLocaleString()} · {access.live ? "Live updates connected" : "Live updates disconnected"}</p> : null}
    {error || access.error ? <p role="alert" className="text-sm">{error || access.error}</p> : null}
    <Button size="sm" variant="ghost" disabled={saving} onClick={access.refresh}>Refresh status</Button>
  </section>;
}
