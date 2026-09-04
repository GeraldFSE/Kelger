import { presenceAvatars, type PresenceAvatarId } from "@/lib/presence";

export type StudyCondition = "no_ai" | "external_ai" | "integrated_ai";

export type StudyEnvironment = {
  id: StudyCondition;
  label: string;
  description: string;
  support: string;
  test: string;
};

export type StudyAssignment = {
  sessionId: string;
  teamId: string;
  condition: StudyCondition;
  taskVersion: string;
  assignedAt: string;
  updatedAt: string;
};

export type StudyUser = {
  id: string;
  email: string;
  name: string;
  avatar: PresenceAvatarId;
  color: string;
  lastSeenAt: string;
};

export type StudyUserAssignment = {
  userId: string;
  condition: StudyCondition;
  updatedAt: string;
};

type StudyConfig = {
  defaultCondition: StudyCondition;
  assignments: Record<string, StudyAssignment>;
  userAssignments: Record<string, StudyUserAssignment>;
  users: Record<string, StudyUser>;
};

const STUDY_CONFIG_KEY = "utc2704:study-config";
const DEFAULT_CONDITION: StudyCondition = "no_ai";
export const DEFAULT_USER_CONDITION: StudyCondition = "no_ai";
export const DEFAULT_TASK_VERSION = "inventory-v1";
export const DEFAULT_TEAM_ID = "pilot-team";

export const STUDY_ENVIRONMENTS: readonly StudyEnvironment[] = [
  {
    id: "no_ai",
    label: "No AI",
    description: "The collaborative editor, validation, and simulation are available without AI support.",
    support: "No AI support",
    test: "Baseline modelling and Systems Thinking performance.",
  },
  {
    id: "external_ai",
    label: "External AI",
    description: "The same tool is used alongside ordinary ChatGPT in a separate window.",
    support: "Separate ChatGPT access",
    test: "Whether generic AI access improves modelling performance.",
  },
  {
    id: "integrated_ai",
    label: "Integrated AI",
    description: "A model-aware assistant uses live graph context and can highlight relevant elements.",
    support: "Model-aware guidance",
    test: "Whether live context and visual grounding add value beyond ChatGPT.",
  },
] as const;

const CONDITIONS = new Set<StudyCondition>(STUDY_ENVIRONMENTS.map((environment) => environment.id));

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

function parseUserAssignment(value: unknown): StudyUserAssignment | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const assignment = value as Partial<StudyUserAssignment>;
  if (typeof assignment.userId !== "string" || !assignment.userId.trim() || !isCondition(assignment.condition) || typeof assignment.updatedAt !== "string") return null;
  return { userId: assignment.userId, condition: assignment.condition, updatedAt: assignment.updatedAt };
}

function isAssignment(value: unknown): value is StudyAssignment {
  return parseAssignment(value) !== null;
}

function isUserAssignment(value: unknown): value is StudyUserAssignment {
  return parseUserAssignment(value) !== null;
}

function isStudyUser(value: unknown): value is StudyUser {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const user = value as Partial<StudyUser>;
  return typeof user.id === "string"
    && Boolean(user.id.trim())
    && typeof user.email === "string"
    && typeof user.name === "string"
    && typeof user.avatar === "string"
    && presenceAvatars.some((avatar) => avatar.id === user.avatar)
    && typeof user.color === "string"
    && /^#[0-9a-f]{6}$/i.test(user.color)
    && typeof user.lastSeenAt === "string";
}

function emptyConfig(): StudyConfig {
  return { defaultCondition: DEFAULT_CONDITION, assignments: {}, userAssignments: {}, users: {} };
}

function readConfig(): StudyConfig {
  if (typeof window === "undefined") return emptyConfig();
  try {
    const raw = window.localStorage.getItem(STUDY_CONFIG_KEY);
    if (!raw) return emptyConfig();
    const parsed = JSON.parse(raw) as Partial<StudyConfig>;
    const assignments = parsed.assignments && typeof parsed.assignments === "object" && !Array.isArray(parsed.assignments)
      ? Object.fromEntries(Object.entries(parsed.assignments as Record<string, unknown>).flatMap(([key, value]) => {
        const assignment = parseAssignment(value);
        return assignment ? [[key, assignment]] : [];
      }))
      : {};
    const userAssignments = parsed.userAssignments && typeof parsed.userAssignments === "object" && !Array.isArray(parsed.userAssignments)
      ? Object.fromEntries(Object.entries(parsed.userAssignments as Record<string, unknown>).flatMap(([key, value]) => {
        const assignment = parseUserAssignment(value);
        return assignment ? [[key, assignment]] : [];
      }))
      : {};
    const users = parsed.users && typeof parsed.users === "object" && !Array.isArray(parsed.users)
      ? Object.fromEntries(Object.entries(parsed.users).filter(([, user]) => isStudyUser(user)))
      : {};
    return {
      defaultCondition: isCondition(parsed.defaultCondition) ? parsed.defaultCondition : DEFAULT_CONDITION,
      assignments,
      userAssignments,
      users,
    };
  } catch {
    return emptyConfig();
  }
}

function writeConfig(config: StudyConfig) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STUDY_CONFIG_KEY, JSON.stringify(config));
    window.dispatchEvent(new CustomEvent("utc2704:study-config-changed"));
  } catch {
    // The in-memory UI still reflects the change if browser storage is unavailable.
  }
}

export function getStudyEnvironment(condition: StudyCondition) {
  return STUDY_ENVIRONMENTS.find((environment) => environment.id === condition) ?? STUDY_ENVIRONMENTS[0];
}

export function getDefaultStudyCondition() {
  return readConfig().defaultCondition;
}

export function setDefaultStudyCondition(condition: StudyCondition) {
  if (!isCondition(condition)) return;
  const config = readConfig();
  writeConfig({ ...config, defaultCondition: condition });
}

export function getStudyAssignment(sessionId: string) {
  const assignment = readConfig().assignments[sessionId];
  return assignment && isAssignment(assignment) ? assignment : null;
}

export function getStudyUserAssignment(userId: string) {
  const assignment = readConfig().userAssignments[userId];
  return assignment && isUserAssignment(assignment) ? assignment : null;
}

export function listStudyUserAssignments() {
  return Object.values(readConfig().userAssignments)
    .filter(isUserAssignment)
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
}

export function rememberStudyUser(user: { id: string; email: string; name: string; avatar: PresenceAvatarId; color: string; lastSeenAt?: string }) {
  const cleanId = user.id.trim();
  if (!cleanId || !user.email.trim()) return null;
  const config = readConfig();
  const entry: StudyUser = {
    id: cleanId,
    email: user.email.trim().toLowerCase(),
    name: user.name.trim() || user.email.split("@")[0]?.trim() || "User",
    avatar: user.avatar,
    color: user.color,
    lastSeenAt: user.lastSeenAt ?? new Date().toISOString(),
  };
  writeConfig({ ...config, users: { ...config.users, [cleanId]: entry } });
  return entry;
}

export function listStudyUsers() {
  return Object.values(readConfig().users)
    .filter(isStudyUser)
    .sort((left, right) => Date.parse(right.lastSeenAt) - Date.parse(left.lastSeenAt) || left.name.localeCompare(right.name));
}

export function setStudyUserAssignment(userId: string, condition: StudyCondition) {
  const cleanUserId = userId.trim();
  if (!cleanUserId || !isCondition(condition)) return null;
  const config = readConfig();
  const assignment: StudyUserAssignment = {
    userId: cleanUserId,
    condition,
    updatedAt: new Date().toISOString(),
  };
  writeConfig({
    ...config,
    userAssignments: { ...config.userAssignments, [cleanUserId]: assignment },
  });
  return assignment;
}

export function clearStudyUserAssignment(userId: string) {
  const config = readConfig();
  if (!config.userAssignments[userId]) return;
  const userAssignments = { ...config.userAssignments };
  delete userAssignments[userId];
  writeConfig({ ...config, userAssignments });
}

export function getStudyCondition(sessionId: string, userId?: string): StudyCondition {
  if (userId) {
    const userAssignment = getStudyUserAssignment(userId);
    if (userAssignment) return userAssignment.condition;
    if (!getStudyAssignment(sessionId)) return DEFAULT_USER_CONDITION;
  }
  return getStudyAssignment(sessionId)?.condition ?? getDefaultStudyCondition();
}

export function listStudyAssignments() {
  return Object.values(readConfig().assignments)
    .filter(isAssignment)
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
}

export function setStudyAssignment(sessionId: string, condition: StudyCondition) {
  const cleanSessionId = sessionId.trim();
  if (!cleanSessionId || !isCondition(condition)) return null;
  const config = readConfig();
  const assignment: StudyAssignment = {
    sessionId: cleanSessionId,
    teamId: DEFAULT_TEAM_ID,
    condition,
    taskVersion: DEFAULT_TASK_VERSION,
    assignedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  writeConfig({
    ...config,
    assignments: { ...config.assignments, [cleanSessionId]: assignment },
  });
  return assignment;
}

export function clearStudyAssignment(sessionId: string) {
  const config = readConfig();
  if (!config.assignments[sessionId]) return;
  const assignments = { ...config.assignments };
  delete assignments[sessionId];
  writeConfig({ ...config, assignments });
}
