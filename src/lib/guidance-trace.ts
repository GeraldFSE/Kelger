import type { IntegratedAIPromptType, InterventionAction, InterventionResponse, InterventionTrigger, StudyCondition } from "@/lib/intervention";

/**
 * Local, bounded trace of integrated-guide turns for the pilot (PRD AI-09).
 *
 * This is pre-consent scaffolding: it lives in browser storage on the
 * learner's device, holds no prompt bodies, emails, or names, and is only
 * exported by an explicit action. When the InsForge research-events table
 * exists, each entry maps onto one `studio_research_events` row with
 * `event_type = "guide_turn"` (see docs/persistence.md).
 */

export const GUIDANCE_TRACE_FORMAT = "utc2704-guidance-trace";
export const GUIDANCE_TRACE_VERSION = 1;
export const MAX_TRACE_ENTRIES = 200;

const TRACE_PREFIX = "utc2704:ai-trace:";

export type GuidanceTraceEntry = {
  id: string;
  sessionId: string;
  condition: StudyCondition;
  taskVersion: string;
  taskStage: string;
  trigger: InterventionTrigger;
  modelRevision: number;
  policyVersion: string;
  action: InterventionAction;
  promptType: IntegratedAIPromptType | null;
  rung: number;
  reasonCodes: string[];
  targetNodeIds: string[];
  targetLinkIds: string[];
  highlightNodeIds: string[];
  highlightLinkIds: string[];
  /** The learner's typed question, if any (bounded). */
  question: string | null;
  /** The guide's delivered message, or null when unavailable. */
  message: string | null;
  outcome: "delivered" | "observed" | "unavailable";
  /** Where an unavailable outcome failed: provider, parse, guard, or network. */
  failureStage: string | null;
  provider: string | null;
  model: string | null;
  occurredAt: string;
};

export type GuidanceTraceExport = {
  format: typeof GUIDANCE_TRACE_FORMAT;
  version: typeof GUIDANCE_TRACE_VERSION;
  sessionId: string;
  exportedAt: string;
  entryCount: number;
  entries: GuidanceTraceEntry[];
};

export function guidanceTraceKey(sessionId: string) {
  return `${TRACE_PREFIX}${encodeURIComponent(sessionId)}`;
}

function createId() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `trace-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strings(value: unknown, limit = 12) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, limit) : [];
}

function isEntry(value: unknown): value is GuidanceTraceEntry {
  return isRecord(value) && typeof value.id === "string" && typeof value.sessionId === "string" && typeof value.occurredAt === "string" && typeof value.outcome === "string";
}

function readEntries(sessionId: string): GuidanceTraceEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(guidanceTraceKey(sessionId));
    const parsed = raw ? JSON.parse(raw) as unknown : [];
    return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
  } catch {
    return [];
  }
}

function writeEntries(sessionId: string, entries: GuidanceTraceEntry[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(guidanceTraceKey(sessionId), JSON.stringify(entries.slice(-MAX_TRACE_ENTRIES)));
    window.dispatchEvent(new CustomEvent("utc2704:guidance-trace-changed", { detail: { sessionId } }));
  } catch {
    // Tracing is best-effort on the local prototype; the guide keeps working without it.
  }
}

export type GuidanceTraceInput = {
  sessionId: string;
  condition: StudyCondition;
  taskVersion: string;
  taskStage: string;
  trigger: InterventionTrigger;
  modelRevision: number;
  question?: string;
};

/** Records a delivered or observed guide turn from the API response. */
export function recordGuidanceResponse(input: GuidanceTraceInput, response: InterventionResponse): GuidanceTraceEntry {
  const entry: GuidanceTraceEntry = {
    id: createId(),
    sessionId: input.sessionId,
    condition: input.condition,
    taskVersion: input.taskVersion,
    taskStage: input.taskStage,
    trigger: input.trigger,
    modelRevision: input.modelRevision,
    policyVersion: response.decision.policyVersion,
    action: response.decision.action,
    promptType: response.promptType ?? null,
    rung: response.decision.rung,
    reasonCodes: strings(response.decision.reasonCodes),
    targetNodeIds: strings(response.decision.targetNodeIds),
    targetLinkIds: strings(response.decision.targetLinkIds),
    highlightNodeIds: strings(response.highlightNodeIds),
    highlightLinkIds: strings(response.highlightLinkIds),
    question: input.question?.trim().slice(0, 1000) || null,
    message: response.message?.slice(0, 600) ?? null,
    outcome: response.message ? "delivered" : "observed",
    failureStage: null,
    provider: response.source === "policy" ? null : response.source,
    model: response.model ?? null,
    occurredAt: new Date().toISOString(),
  };
  writeEntries(input.sessionId, [...readEntries(input.sessionId), entry]);
  return entry;
}

/** Records a turn where no guidance reached the learner (503, network failure, or malformed reply). */
export function recordGuidanceUnavailable(input: GuidanceTraceInput, failureStage: string, policyVersion = "unknown"): GuidanceTraceEntry {
  const entry: GuidanceTraceEntry = {
    id: createId(),
    sessionId: input.sessionId,
    condition: input.condition,
    taskVersion: input.taskVersion,
    taskStage: input.taskStage,
    trigger: input.trigger,
    modelRevision: input.modelRevision,
    policyVersion,
    action: "observe",
    promptType: null,
    rung: 0,
    reasonCodes: [],
    targetNodeIds: [],
    targetLinkIds: [],
    highlightNodeIds: [],
    highlightLinkIds: [],
    question: input.question?.trim().slice(0, 1000) || null,
    message: null,
    outcome: "unavailable",
    failureStage: failureStage.slice(0, 40),
    provider: null,
    model: null,
    occurredAt: new Date().toISOString(),
  };
  writeEntries(input.sessionId, [...readEntries(input.sessionId), entry]);
  return entry;
}

export function listGuidanceTrace(sessionId: string) {
  return readEntries(sessionId);
}

export function clearGuidanceTrace(sessionId: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(guidanceTraceKey(sessionId));
    window.dispatchEvent(new CustomEvent("utc2704:guidance-trace-changed", { detail: { sessionId } }));
  } catch {
    // Nothing else to clean up when storage is unavailable.
  }
}

export function createGuidanceTraceExport(sessionId: string): GuidanceTraceExport {
  const entries = readEntries(sessionId);
  return {
    format: GUIDANCE_TRACE_FORMAT,
    version: GUIDANCE_TRACE_VERSION,
    sessionId,
    exportedAt: new Date().toISOString(),
    entryCount: entries.length,
    entries,
  };
}
