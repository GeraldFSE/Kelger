import { parseModelSettings, type ModelSettings } from "@/lib/model-settings";

/**
 * Per-project time bounds kept on this device. The cloud project's
 * `model_settings` is authoritative; this copy covers a backend that has not
 * stored them yet and the moment between creating a project and opening it.
 * The key keeps its legacy name so existing browsers keep their settings.
 */
function sessionSettingsKey(sessionId: string) {
  return `utc2704:session-settings:${encodeURIComponent(sessionId)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readLocalModelSettings(sessionId: string): ModelSettings | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(sessionSettingsKey(sessionId));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return isRecord(parsed) ? parseModelSettings(parsed.model) : null;
  } catch {
    return null;
  }
}

export function writeLocalModelSettings(sessionId: string, settings: ModelSettings) {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(sessionSettingsKey(sessionId));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    window.localStorage.setItem(sessionSettingsKey(sessionId), JSON.stringify({ ...(isRecord(parsed) ? parsed : {}), model: settings }));
  } catch {
    // Storage may be unavailable (private mode); the in-memory settings still apply to this visit.
  }
}
