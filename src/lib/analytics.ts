import type { GraphNodeKind } from "@/lib/demo-model";
import type { LocalSession } from "@/lib/session-registry";
import { DEFAULT_USER_CONDITION, type StudyAssignment, type StudyCondition, type StudyUserAssignment } from "@/lib/study-environments";

export type ModelAnalytics = {
  projects: number;
  nodes: number;
  arrows: number;
  changes: number;
  privateProjects: number;
  sharedProjects: number;
  emptyProjects: number;
  nodesByKind: Record<GraphNodeKind, number>;
  projectsWithStocks: number;
  projectsWithFlows: number;
  projectsWithStockFlowLinks: number;
};

export type AdminAnalytics = ModelAnalytics & {
  defaultCondition: StudyCondition;
  users: number;
  assignedUsers: number;
  unassignedUsers: number;
  userModes: Record<StudyCondition, number>;
  projectModes: Record<StudyCondition, number>;
  unassignedProjects: number;
};

const NODE_KINDS: GraphNodeKind[] = ["variable", "stock", "flow", "cloud", "loop"];
const CONDITIONS: StudyCondition[] = ["no_ai", "external_ai", "integrated_ai"];

function emptyNodeCounts(): Record<GraphNodeKind, number> {
  return { variable: 0, stock: 0, flow: 0, cloud: 0, loop: 0 };
}

function emptyConditionCounts(): Record<StudyCondition, number> {
  return { no_ai: 0, external_ai: 0, integrated_ai: 0 };
}

export function buildModelAnalytics(sessions: LocalSession[]): ModelAnalytics {
  const nodesByKind = emptyNodeCounts();
  let nodes = 0;
  let arrows = 0;
  let changes = 0;
  let privateProjects = 0;
  let sharedProjects = 0;
  let emptyProjects = 0;
  let projectsWithStocks = 0;
  let projectsWithFlows = 0;
  let projectsWithStockFlowLinks = 0;

  for (const session of sessions) {
    nodes += session.nodes.length;
    arrows += session.edges.length;
    changes += session.revision;
    if (session.privacy === "shared") sharedProjects += 1;
    else privateProjects += 1;
    if (!session.nodes.length) emptyProjects += 1;

    const nodeKinds = new Map(session.nodes.map((node) => [node.id, node.kind]));
    let hasStock = false;
    let hasFlow = false;
    let hasStockFlowLink = false;
    for (const node of session.nodes) {
      if (NODE_KINDS.includes(node.kind)) nodesByKind[node.kind] += 1;
      if (node.kind === "stock") hasStock = true;
      if (node.kind === "flow") hasFlow = true;
    }
    for (const edge of session.edges) {
      const fromKind = nodeKinds.get(edge.from);
      const toKind = nodeKinds.get(edge.to);
      if (edge.kind === "flow") hasFlow = true;
      if ((fromKind === "flow" && toKind === "stock") || (fromKind === "stock" && toKind === "flow")) {
        hasStockFlowLink = true;
      }
      if (edge.kind === "flow" && fromKind && toKind) hasStockFlowLink = true;
    }
    if (hasStock) projectsWithStocks += 1;
    if (hasFlow) projectsWithFlows += 1;
    if (hasStockFlowLink) projectsWithStockFlowLinks += 1;
  }

  return {
    projects: sessions.length,
    nodes,
    arrows,
    changes,
    privateProjects,
    sharedProjects,
    emptyProjects,
    nodesByKind,
    projectsWithStocks,
    projectsWithFlows,
    projectsWithStockFlowLinks,
  };
}

export function buildAdminAnalytics(
  sessions: LocalSession[],
  users: { id: string }[],
  userAssignments: StudyUserAssignment[],
  projectAssignments: StudyAssignment[],
  defaultCondition: StudyCondition,
): AdminAnalytics {
  const model = buildModelAnalytics(sessions);
  const userModes = emptyConditionCounts();
  const projectModes = emptyConditionCounts();
  const projectIds = new Set(sessions.map((session) => session.sessionId));

  const assignmentsByUser = new Map(userAssignments.map((assignment) => [assignment.userId, assignment]));
  for (const user of users) userModes[assignmentsByUser.get(user.id)?.condition ?? DEFAULT_USER_CONDITION] += 1;
  for (const assignment of projectAssignments) {
    if (projectIds.has(assignment.sessionId)) projectModes[assignment.condition] += 1;
  }

  const assignedUsers = Object.values(userModes).reduce((total, count) => total + count, 0);
  const assignedProjects = Object.values(projectModes).reduce((total, count) => total + count, 0);

  return {
    ...model,
    defaultCondition,
    users: users.length,
    assignedUsers,
    unassignedUsers: Math.max(0, users.length - assignedUsers),
    userModes,
    projectModes,
    unassignedProjects: Math.max(0, sessions.length - assignedProjects),
  };
}

export function formatAnalyticsDate(value: string) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || timestamp === 0) return "Not saved yet";
  const age = Math.max(0, Date.now() - timestamp);
  if (age < 60_000) return "Just now";
  if (age < 3_600_000) return `${Math.floor(age / 60_000)}m ago`;
  if (age < 86_400_000) return `${Math.floor(age / 3_600_000)}h ago`;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(timestamp);
}
