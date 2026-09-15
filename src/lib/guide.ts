import type { ChatRole } from "@/lib/ai-provider";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { normalizeDiagnostics, type Diagnostic } from "@/lib/model-diagnostics";
import type { PreparedContext } from "@/lib/assistant-context";
import { normalizeSettings, type SimulationSettings } from "@/lib/sim-model";

/**
 * MVP guide contract. The browser sends the learner's question (or none for
 * "Next step"), the recent chat history, and the live model; the server
 * answers with one message and the IDs it is talking about. There is no
 * policy layer: the model itself decides what to say, within one fixed
 * system prompt and a thin leak check.
 */

export type StudyCondition = "no_ai" | "external_ai" | "integrated_ai";
export type GuideTrigger = "request" | "simulation";
export type GuideSource = "openai" | "gemini" | "ollama";

/** One prior conversation turn, learner or guide. */
export type GuideChatTurn = { role: Extract<ChatRole, "user" | "assistant">; content: string };

/** What the guide learns about one simulation run: labels, values and numeric summary metrics only. */
export type GuideSimulationRun = {
  simulationVersion?: string;
  settings?: SimulationSettings;
  overshootReference?: "final_sample";
  runId: string;
  kind?: "base" | "parameter" | "delay";
  changedVariable: string;
  value: number;
  modelRevision: number;
  occurredAt: string;
  stock?: string;
  summaryMetrics: Record<string, number>;
  errors?: string[];
};

export type GuideRequest = {
  sessionId: string;
  condition: StudyCondition;
  trigger: GuideTrigger;
  /** Study task pack version; selects server-side task checks and leak patterns. */
  taskVersion?: string;
  taskStage?: string;
  question?: string;
  modelRevision?: number;
  selectedNodeId?: string;
  contextNodeIds?: string[];
  learnerPrediction?: string;
  /** Bounded run summaries (PRD `SimulationRunSummary`); never series data. */
  simulationRuns?: GuideSimulationRun[];
  history: GuideChatTurn[];
  /** Lossy excerpts of older conversation; never authoritative model data. */
  summary?: string;
  compactions?: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Client-supplied diagnostics; the server keeps only simulation-run errors from these. */
  diagnostics?: Diagnostic[];
};

export type GuideResponse = {
  message: string;
  highlightNodeIds: string[];
  highlightLinkIds: string[];
  /** The model's own short reason for the highlight, when it used the highlight tool. */
  highlightReason?: string;
  /** True when the highlight came from the highlight_elements tool rather than JSON fields. */
  viaTool?: boolean;
  source: GuideSource;
  model: string;
  context?: PreparedContext;
};

export type GuideFailureStage = "provider" | "parse" | "guard";

export type GuideErrorResponse = {
  error: string;
  code: "AI_UNAVAILABLE";
  stage: GuideFailureStage;
  detail: string;
};

export const MAX_GUIDE_HISTORY = 128;
export const MAX_GUIDE_NODES = 120;
export const MAX_GUIDE_EDGES = 240;
export const MAX_QUESTION_LENGTH = 1000;
const MAX_TURN_LENGTH = 1200;

const DIRECT_ANSWER_PATTERNS = [
  /\banswer key\b/i,
  /\b(?:correct|final|exact|complete)\s+(?:answer|model|diagram|equation|connection)\b/i,
  /\b(?:give|tell|show)\s+(?:me\s+)?(?:the\s+)?(?:answer|solution|completed model|correct model)\b/i,
  /\b(?:solve|complete|fill in)\s+(?:the\s+)?(?:model|diagram|task|answer)\b/i,
];

/** Used for the trace only: the MVP does not route on this. */
export function isDirectAnswerRequest(question?: string) {
  return Boolean(question?.trim() && DIRECT_ANSWER_PATTERNS.some((pattern) => pattern.test(question)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isGraphNode(value: unknown): value is GraphNode {
  return isRecord(value) && typeof value.id === "string" && typeof value.label === "string" && typeof value.kind === "string"
    && typeof value.x === "number" && Number.isFinite(value.x) && typeof value.y === "number" && Number.isFinite(value.y);
}

function isGraphEdge(value: unknown): value is GraphEdge {
  return isRecord(value) && typeof value.id === "string" && typeof value.from === "string" && typeof value.to === "string";
}

const MAX_RUN_METRICS = 16;

/** Keeps only the summary fields of a run, so series data or arbitrary payloads never reach the prompt. */
export function normalizeSimulationRuns(value: unknown): GuideSimulationRun[] {
  if (!Array.isArray(value)) return [];
  const runs: GuideSimulationRun[] = [];
  for (const item of value.slice(-6)) {
    if (!isRecord(item) || typeof item.runId !== "string" || typeof item.changedVariable !== "string") continue;
    const metrics = isRecord(item.summaryMetrics)
      ? Object.fromEntries(Object.entries(item.summaryMetrics).filter(([, metric]) => typeof metric === "number" && Number.isFinite(metric)).slice(0, MAX_RUN_METRICS)) as Record<string, number>
      : {};
    const controls = isRecord(item.settings) ? normalizeSettings({
      initialTime: typeof item.settings.initialTime === "number" ? item.settings.initialTime : NaN,
      finalTime: typeof item.settings.finalTime === "number" ? item.settings.finalTime : NaN,
      timeStep: typeof item.settings.timeStep === "number" ? item.settings.timeStep : NaN,
      savePer: typeof item.settings.savePer === "number" ? item.settings.savePer : NaN,
      ...(typeof item.settings.timeUnit === "string" ? { timeUnit: item.settings.timeUnit.slice(0, 40) } : {}),
      ...(typeof item.settings.allowNegativeStocks === "boolean" ? { allowNegativeStocks: item.settings.allowNegativeStocks } : {}),
    }) : null;
    runs.push({
      ...(typeof item.simulationVersion === "string" ? { simulationVersion: item.simulationVersion.slice(0, 40) } : {}),
      ...(controls && !controls.issues.length ? { settings: controls.settings } : {}),
      ...(item.overshootReference === "final_sample" ? { overshootReference: "final_sample" as const } : {}),
      runId: item.runId.slice(0, 80),
      ...(item.kind === "base" || item.kind === "parameter" || item.kind === "delay" ? { kind: item.kind } : {}),
      changedVariable: item.changedVariable.slice(0, 120),
      value: typeof item.value === "number" && Number.isFinite(item.value) ? item.value : 0,
      modelRevision: typeof item.modelRevision === "number" && Number.isFinite(item.modelRevision) ? item.modelRevision : 0,
      occurredAt: typeof item.occurredAt === "string" ? item.occurredAt.slice(0, 40) : "",
      ...(typeof item.stock === "string" && item.stock.trim() ? { stock: item.stock.slice(0, 120) } : {}),
      summaryMetrics: metrics,
      ...(Array.isArray(item.errors) ? { errors: item.errors.filter((error): error is string => typeof error === "string").slice(0, 3).map((error) => error.slice(0, 200)) } : {}),
    });
  }
  return runs;
}

function normalizeHistory(value: unknown): GuideChatTurn[] {
  if (!Array.isArray(value)) return [];
  const turns: GuideChatTurn[] = [];
  for (const item of value) {
    if (!isRecord(item) || (item.role !== "user" && item.role !== "assistant") || typeof item.content !== "string") continue;
    const content = item.content.trim().slice(0, MAX_TURN_LENGTH);
    if (!content) continue;
    turns.push({ role: item.role, content });
  }
  return turns.slice(-MAX_GUIDE_HISTORY);
}

/** Validates and bounds an untrusted request body; returns null when it is not a guide request at all. */
export function normalizeGuideRequest(value: unknown): GuideRequest | null {
  if (!isRecord(value)) return null;
  if (typeof value.sessionId !== "string" || !value.sessionId.trim()) return null;
  if (value.condition !== "no_ai" && value.condition !== "external_ai" && value.condition !== "integrated_ai") return null;
  if (value.trigger !== "request" && value.trigger !== "simulation") return null;
  if (!Array.isArray(value.nodes) || !Array.isArray(value.edges)) return null;

  const nodes = value.nodes.slice(0, MAX_GUIDE_NODES).filter(isGraphNode);
  const edges = value.edges.slice(0, MAX_GUIDE_EDGES).filter(isGraphEdge);
  if (nodes.length !== Math.min(value.nodes.length, MAX_GUIDE_NODES) || edges.length !== Math.min(value.edges.length, MAX_GUIDE_EDGES)) return null;

  const question = typeof value.question === "string" ? value.question.trim().slice(0, MAX_QUESTION_LENGTH) : "";
  return {
    sessionId: value.sessionId.trim().slice(0, 120),
    condition: value.condition,
    trigger: value.trigger,
    taskVersion: typeof value.taskVersion === "string" && value.taskVersion.trim() ? value.taskVersion.trim().slice(0, 60) : undefined,
    taskStage: typeof value.taskStage === "string" && value.taskStage.trim() ? value.taskStage.trim().slice(0, 60) : undefined,
    question: question || undefined,
    modelRevision: typeof value.modelRevision === "number" && Number.isFinite(value.modelRevision) ? Math.max(0, Math.round(value.modelRevision)) : undefined,
    selectedNodeId: typeof value.selectedNodeId === "string" && value.selectedNodeId.trim() ? value.selectedNodeId.slice(0, 120) : undefined,
    contextNodeIds: Array.isArray(value.contextNodeIds) ? [...new Set(value.contextNodeIds.filter((id): id is string => typeof id === "string" && nodes.some((node) => node.id === id)))].slice(0, 8) : undefined,
    learnerPrediction: typeof value.learnerPrediction === "string" && value.learnerPrediction.trim() ? value.learnerPrediction.trim().slice(0, MAX_QUESTION_LENGTH) : undefined,
    simulationRuns: Array.isArray(value.simulationRuns) ? normalizeSimulationRuns(value.simulationRuns) : undefined,
    history: normalizeHistory(value.history),
    summary: typeof value.summary === "string" ? value.summary.slice(0, 3600) : undefined,
    compactions: typeof value.compactions === "number" && Number.isFinite(value.compactions) ? Math.max(0, Math.min(100000, Math.floor(value.compactions))) : undefined,
    nodes,
    edges,
    diagnostics: value.diagnostics !== undefined ? normalizeDiagnostics(value.diagnostics) : undefined,
  };
}

/** Keeps only highlight IDs that exist in the submitted model, de-duplicated and bounded. */
export function filterHighlightIds(ids: string[], nodes: GraphNode[], edges: GraphEdge[]) {
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edgeIds = new Set(edges.map((edge) => edge.id));
  const unique = [...new Set(ids)];
  return {
    highlightNodeIds: unique.filter((id) => nodeIds.has(id)).slice(0, 8),
    highlightLinkIds: unique.filter((id) => edgeIds.has(id)).slice(0, 8),
  };
}
