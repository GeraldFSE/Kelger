/**
 * Legacy study-condition values. There are no AI-access groups any more: every
 * user gets the same eligibility. What remains reads assignments that older
 * projects saved in this browser, so exports and saved chats stay compatible.
 */

export type StudyCondition = "no_ai" | "external_ai" | "integrated_ai";

export type StudyAssignment = {
  sessionId: string;
  teamId: string;
  condition: StudyCondition;
  taskVersion: string;
  assignedAt: string;
  updatedAt: string;
};

const STUDY_CONFIG_KEY = "utc2704:study-config";
// Legacy wire value retained for existing chat storage and exports, not a group.
const DEFAULT_CONDITION: StudyCondition = "integrated_ai";
export const DEFAULT_TASK_VERSION = "inventory-v1";
const DEFAULT_TEAM_ID = "pilot-team";
const CONDITIONS = new Set<StudyCondition>(["no_ai", "external_ai", "integrated_ai"]);

function isCondition(value: unknown): value is StudyCondition {
  return typeof value === "string" && CONDITIONS.has(value as StudyCondition);
}

function parseAssignment(value: unknown): StudyAssignment | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const assignment = value as Partial<StudyAssignment>;
  if (typeof assignment.sessionId !== "string" || !assignment.sessionId.trim() || !isCondition(assignment.condition) || typeof assignment.updatedAt !== "string") return null;
  return {
    sessionId: assignment.sessionId,
    teamId: typeof assignment.teamId === "string" && assignment.teamId.trim() ? assignment.teamId : DEFAULT_TEAM_ID,
    condition: assignment.condition,
    taskVersion: typeof assignment.taskVersion === "string" && assignment.taskVersion.trim() ? assignment.taskVersion : DEFAULT_TASK_VERSION,
    assignedAt: typeof assignment.assignedAt === "string" ? assignment.assignedAt : assignment.updatedAt,
    updatedAt: assignment.updatedAt,
  };
}

/** The assignment an older project stored for itself on this device, if any (kept for its task version in exports). */
export function getStudyAssignment(sessionId: string): StudyAssignment | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STUDY_CONFIG_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    const assignments = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as { assignments?: unknown }).assignments : undefined;
    if (typeof assignments !== "object" || assignments === null || Array.isArray(assignments)) return null;
    return parseAssignment((assignments as Record<string, unknown>)[sessionId]);
  } catch {
    return null;
  }
}

/** Every user has the same assistant eligibility; stored assignments no longer change it. */
export function getStudyCondition(_sessionId: string, _userId?: string): StudyCondition {
  return DEFAULT_CONDITION;
}
