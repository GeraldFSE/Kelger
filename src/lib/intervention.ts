import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { diagnoseModel, normalizeDiagnostics, sortDiagnostics, type Diagnostic, type DiagnosticSeverity } from "@/lib/model-diagnostics";

export type StudyCondition = "no_ai" | "external_ai" | "integrated_ai";
export type InterventionTrigger = "request" | "simulation";
/**
 * Step-by-step guidance rungs. `next_step` points at which part of the model
 * to look at and what to check; `targeted_hint` says what is wrong there and
 * the kind of fix; `explanation` answers a general concept question. `observe`
 * is the real no-message outcome for non-integrated conditions.
 */
export type InterventionAction = "observe" | "next_step" | "targeted_hint" | "explanation";
export type IntegratedAIPromptType = "next_step" | "targeted_hint" | "explanation";

/** One prior guide turn, sent back by the client so escalation is stateless. */
export type GuidanceHistoryEntry = {
  promptType: IntegratedAIPromptType;
  targetNodeIds: string[];
  targetLinkIds: string[];
  /** Diagnostic code the turn addressed; used for escalation when no element was targeted. */
  focusCode?: string;
  revision: number;
};

/** Structured, ID-bearing diagnostics; see `src/lib/model-diagnostics.ts`. */
export type InterventionDiagnostics = Diagnostic[];

export type InterventionRequest = {
  sessionId: string;
  condition: StudyCondition;
  trigger: InterventionTrigger;
  question?: string;
  selectedNodeId?: string;
  modelRevision?: number;
  /** Study task pack version; selects server-side task checks. */
  taskVersion?: string;
  taskStage?: string;
  learnerPrediction?: string;
  parameters?: Record<string, number>;
  delays?: Record<string, number>;
  recentChanges?: Array<Record<string, unknown>>;
  simulationRuns?: Array<Record<string, unknown>>;
  /** Most recent guide turns first-to-last; bounded by MAX_HISTORY. */
  history?: GuidanceHistoryEntry[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  diagnostics?: InterventionDiagnostics;
};

export type InterventionDecision = {
  action: InterventionAction;
  targetNodeIds: string[];
  targetLinkIds: string[];
  /** Targets plus their one-hop neighbourhood: the only IDs a provider may highlight. */
  allowedNodeIds: string[];
  allowedLinkIds: string[];
  /** 0 = first look at this target, 1 = repeat request on the same target. */
  rung: number;
  /** The finding this step must address; model-level findings have no target IDs. */
  focus: { code: string; severity: DiagnosticSeverity; message: string } | null;
  reasonCodes: string[];
  cooldownMs: number;
  policyVersion: string;
};

export type InterventionSource = "openai" | "ollama" | "policy";

export type InterventionResponse = {
  decision: InterventionDecision;
  message: string | null;
  /** Which layer produced the message: a phrasing provider, or the policy alone (observe). */
  source: InterventionSource;
  /** IDs to highlight on the canvas: provider-chosen from the allowed set, else the policy targets. */
  highlightNodeIds: string[];
  highlightLinkIds: string[];
  promptType?: IntegratedAIPromptType | null;
  /** Provider model identifier, for the study trace. Absent when source is "policy". */
  model?: string;
  notice?: string;
};

export const INTERVENTION_LADDER: readonly InterventionAction[] = [
  "observe",
  "next_step",
  "targeted_hint",
] as const;

export const POLICY_VERSION = "local-rules-v2";
export const MAX_HISTORY = 12;
/** Task stages where a learner must write a prediction before stronger help. */
const PREDICTION_GATED_STAGES = new Set(["simulation", "sensitivity", "delay"]);

const DIRECT_ANSWER_PATTERNS = [
  /\banswer key\b/i,
  /\b(?:correct|final|exact|complete)\s+(?:answer|model|diagram|equation|connection)\b/i,
  /\b(?:give|tell|show)\s+(?:me\s+)?(?:the\s+)?(?:answer|solution|completed model|correct model)\b/i,
  /\bwhat\s+(?:should|do)\s+i\s+(?:add|connect|change|write|draw|put)\b/i,
  /\bwhich\s+(?:node|variable|stock|flow|arrow|link).*(?:add|connect|change|use)\b/i,
  /\b(?:solve|complete|fill in)\s+(?:the\s+)?(?:model|diagram|task|answer)\b/i,
];

export function isDirectAnswerRequest(question?: string) {
  return Boolean(question?.trim() && DIRECT_ANSWER_PATTERNS.some((pattern) => pattern.test(question)));
}

/** Questions about the learner's own work or next move: these get a guided step, not a concept explanation. */
const GUIDANCE_REQUEST_PATTERNS = [
  /\b(?:what|where)\s+(?:should|do|can|could|would)\s+(?:i|we)\b/i,
  /\bwhat(?:'s| is)\s+(?:next|wrong|missing|the (?:next|first) step)\b/i,
  /\b(?:next step|what next|now what|where (?:do|should) i start|how (?:do|should|can) (?:i|we)\b)/i,
  /\b(?:am i|are we|is (?:this|that|it|my))\s+(?:right|correct|done|missing|wrong|on the right track)\b/i,
  /\b(?:check|review|look at)\s+(?:my|our|the)\s+(?:model|diagram|loop|stock|flow|equation)/i,
  /\b(?:my|our)\s+(?:model|diagram|stock|flow|loop|equation|inventory)\b/i,
  /\b(?:after|before|once)\s+(?:i|we)\s+(?:add|added|connect|make|draw|build|finish)/i,
  /\b(?:help|stuck|hint|guide me)\b/i,
];

/** Questions about a Systems Thinking idea in general, phrased without reference to the learner's own model. */
const CONCEPT_QUESTION_PATTERNS = [
  /\b(?:an?\s+)?examples?\s+of\b/i,
  /^(?:give|show)\s+(?:me\s+)?(?:an?\s+)?examples?\b/i,
  /^(?:what|which)\s+(?:is|are|does|do)\s+(?:a|an|the)?\s*(?!next\b|wrong\b|missing\b)/i,
  /^(?:why|when)\s+(?:is|are|does|do|would|should|can)\b/i,
  /^(?:explain|define|describe)\b/i,
  /\bdifference between\b/i,
  /\bwhat does\s+\w+\s+mean\b/i,
  /\bwhat is (?:meant by|the meaning of)\b/i,
];

export function isGuidanceRequest(question?: string) {
  return Boolean(question?.trim() && GUIDANCE_REQUEST_PATTERNS.some((pattern) => pattern.test(question)));
}

/**
 * Concept questions are answered without model targets. Anything that refers
 * to the learner's own model or asks what to do is routed to the guided ladder
 * instead, so "what should I do next?" gets a next step rather than a definition.
 */
export function isConceptualQuestion(question?: string) {
  const trimmed = question?.trim();
  if (!trimmed || isDirectAnswerRequest(trimmed) || isGuidanceRequest(trimmed)) return false;
  return CONCEPT_QUESTION_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function uniqueIds(ids: string[]) {
  return [...new Set(ids.filter(Boolean))].slice(0, 3);
}

export function getGraphDiagnostics(nodes: GraphNode[], edges: GraphEdge[]): InterventionDiagnostics {
  return diagnoseModel(nodes, edges);
}

/**
 * Targets come from the most severe diagnostic that names real elements; a
 * learner's explicit selection is added alongside so guidance stays anchored
 * to what they are looking at. Label matching is never used.
 */
function selectedTargets(request: InterventionRequest, diagnostics: InterventionDiagnostics) {
  const nodeIds = new Set(request.nodes.map((node) => node.id));
  const linkIds = new Set(request.edges.map((edge) => edge.id));
  const ordered = sortDiagnostics(diagnostics);
  // Prefer the most severe finding that names real elements; otherwise keep the
  // most severe model-level finding as the focus with no targets at all. Never
  // invent a target from an arbitrary node: ungrounded guidance reads as noise.
  const grounded = ordered.find((diagnostic) => diagnostic.nodeIds.some((id) => nodeIds.has(id)) || diagnostic.linkIds.some((id) => linkIds.has(id)));
  const focus = grounded ?? ordered[0] ?? null;
  const targetNodeIds = grounded ? grounded.nodeIds.filter((id) => nodeIds.has(id)) : [];
  const targetLinkIds = grounded ? grounded.linkIds.filter((id) => linkIds.has(id)) : [];
  if (request.selectedNodeId && nodeIds.has(request.selectedNodeId) && !targetNodeIds.includes(request.selectedNodeId)) {
    targetNodeIds.unshift(request.selectedNodeId);
  }
  return {
    nodeIds: uniqueIds(targetNodeIds),
    linkIds: uniqueIds(targetLinkIds),
    focus: focus ? { code: focus.code, severity: focus.severity, message: focus.message } : null,
  };
}

function sameTarget(entry: GuidanceHistoryEntry, targets: { nodeIds: string[]; linkIds: string[]; focus?: { code: string } | null }) {
  const primary = targets.nodeIds[0] ?? targets.linkIds[0];
  if (!primary) return Boolean(targets.focus && entry.focusCode === targets.focus.code && !entry.targetNodeIds.length && !entry.targetLinkIds.length);
  return entry.targetNodeIds.includes(primary) || entry.targetLinkIds.includes(primary);
}

/**
 * Counts how many of the most recent guide turns already addressed the same
 * primary target. The count resets as soon as a turn addressed something else,
 * so escalation only happens on repeated requests about one place in the model.
 */
export function repeatCountForTarget(history: GuidanceHistoryEntry[] | undefined, targets: { nodeIds: string[]; linkIds: string[]; focus?: { code: string } | null }) {
  let count = 0;
  for (let index = (history?.length ?? 0) - 1; index >= 0; index -= 1) {
    const entry = history![index];
    if (entry.promptType === "explanation") continue;
    if (!sameTarget(entry, targets)) break;
    count += 1;
  }
  return count;
}

function neighbourhood(request: InterventionRequest, targets: { nodeIds: string[]; linkIds: string[] }) {
  const nodeIds = new Set(targets.nodeIds);
  const linkIds = new Set(targets.linkIds);
  for (const edge of request.edges) {
    if (linkIds.has(edge.id)) {
      nodeIds.add(edge.from);
      nodeIds.add(edge.to);
    }
  }
  for (const edge of request.edges) {
    if (targets.nodeIds.includes(edge.from) || targets.nodeIds.includes(edge.to)) {
      linkIds.add(edge.id);
      nodeIds.add(edge.from);
      nodeIds.add(edge.to);
    }
  }
  const validNodes = new Set(request.nodes.map((node) => node.id));
  const validLinks = new Set(request.edges.map((edge) => edge.id));
  return {
    allowedNodeIds: [...nodeIds].filter((id) => validNodes.has(id)).slice(0, 12),
    allowedLinkIds: [...linkIds].filter((id) => validLinks.has(id)).slice(0, 12),
  };
}

function predictionRequired(request: InterventionRequest) {
  const stage = request.taskStage?.trim().toLowerCase();
  const gated = request.trigger === "simulation" || (stage !== undefined && PREDICTION_GATED_STAGES.has(stage));
  return gated && !request.learnerPrediction?.trim();
}

export function chooseIntervention(request: InterventionRequest): InterventionDecision {
  const diagnostics = request.diagnostics ?? getGraphDiagnostics(request.nodes, request.edges);
  const targets = selectedTargets(request, diagnostics);
  const hasErrors = diagnostics.some((diagnostic) => diagnostic.severity === "error");
  const repeats = repeatCountForTarget(request.history, targets);
  const policyBase = {
    targetNodeIds: targets.nodeIds,
    targetLinkIds: targets.linkIds,
    ...neighbourhood(request, targets),
    rung: 0,
    focus: targets.focus,
    cooldownMs: 0,
    policyVersion: POLICY_VERSION,
  };

  if (request.condition !== "integrated_ai") {
    return { ...policyBase, action: "observe", reasonCodes: ["integrated_ai_only"] };
  }

  if (request.trigger === "request" && isConceptualQuestion(request.question)) {
    return { ...policyBase, targetNodeIds: [], targetLinkIds: [], allowedNodeIds: [], allowedLinkIds: [], focus: null, action: "explanation", reasonCodes: ["conceptual_question", "answer_key_boundary"] };
  }

  const reasonCodes: string[] = [request.trigger === "request" ? "explicit_request" : hasErrors ? "simulation_error" : "simulation_complete"];
  if (hasErrors) reasonCodes.push("diagnostic_present");

  // Direct answer requests are redirected to the first rung and never escalate.
  if (request.trigger === "request" && isDirectAnswerRequest(request.question)) {
    return { ...policyBase, action: "next_step", reasonCodes: [...reasonCodes, "direct_answer_request", "one_step_guardrail"] };
  }

  if (predictionRequired(request)) {
    return { ...policyBase, action: "next_step", reasonCodes: [...reasonCodes, "prediction_required"] };
  }

  if (repeats >= 1) {
    return { ...policyBase, rung: 1, action: "targeted_hint", reasonCodes: [...reasonCodes, "repeat_request_same_target"] };
  }
  return { ...policyBase, action: "next_step", reasonCodes };
}

function normalizeHistory(value: unknown): GuidanceHistoryEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const entries: GuidanceHistoryEntry[] = [];
  for (const item of value.slice(-MAX_HISTORY * 2)) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const entry = item as Partial<GuidanceHistoryEntry>;
    if (entry.promptType !== "next_step" && entry.promptType !== "targeted_hint" && entry.promptType !== "explanation") continue;
    const ids = (list: unknown) => Array.isArray(list) ? list.filter((id): id is string => typeof id === "string" && id.trim().length > 0).slice(0, 8) : [];
    entries.push({
      promptType: entry.promptType,
      targetNodeIds: ids(entry.targetNodeIds),
      targetLinkIds: ids(entry.targetLinkIds),
      ...(typeof entry.focusCode === "string" && entry.focusCode.trim() ? { focusCode: entry.focusCode.slice(0, 60) } : {}),
      revision: typeof entry.revision === "number" && Number.isFinite(entry.revision) ? Math.max(0, Math.round(entry.revision)) : 0,
    });
  }
  return entries.slice(-MAX_HISTORY);
}

export function normalizeInterventionRequest(value: unknown): InterventionRequest | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const input = value as Partial<InterventionRequest>;
  if (typeof input.sessionId !== "string" || !input.sessionId.trim()) return null;
  if (input.condition !== "no_ai" && input.condition !== "external_ai" && input.condition !== "integrated_ai") return null;
  if (input.trigger !== "request" && input.trigger !== "simulation") return null;
  if (!Array.isArray(input.nodes) || !Array.isArray(input.edges)) return null;
  const question = typeof input.question === "string" ? input.question.trim().slice(0, 1000) : undefined;
  const nodes = input.nodes.slice(0, 120).filter((node): node is GraphNode => typeof node === "object" && node !== null && typeof node.id === "string" && typeof node.label === "string" && typeof node.kind === "string" && typeof node.x === "number" && Number.isFinite(node.x) && typeof node.y === "number" && Number.isFinite(node.y));
  const edges = input.edges.slice(0, 240).filter((edge): edge is GraphEdge => typeof edge === "object" && edge !== null && typeof edge.id === "string" && typeof edge.from === "string" && typeof edge.to === "string");
  if (nodes.length !== Math.min(input.nodes.length, 120) || edges.length !== Math.min(input.edges.length, 240)) return null;
  const diagnostics = input.diagnostics !== undefined ? normalizeDiagnostics(input.diagnostics) : undefined;

  return {
    sessionId: input.sessionId.trim().slice(0, 120),
    condition: input.condition,
    trigger: input.trigger,
    question,
    selectedNodeId: typeof input.selectedNodeId === "string" ? input.selectedNodeId.slice(0, 120) : undefined,
    modelRevision: typeof input.modelRevision === "number" && Number.isFinite(input.modelRevision) ? Math.max(0, Math.round(input.modelRevision)) : undefined,
    taskVersion: typeof input.taskVersion === "string" && input.taskVersion.trim() ? input.taskVersion.trim().slice(0, 60) : undefined,
    taskStage: typeof input.taskStage === "string" ? input.taskStage.trim().slice(0, 120) : undefined,
    learnerPrediction: typeof input.learnerPrediction === "string" ? input.learnerPrediction.trim().slice(0, 1000) : undefined,
    parameters: input.parameters && typeof input.parameters === "object" && !Array.isArray(input.parameters)
      ? Object.fromEntries(Object.entries(input.parameters).filter(([, value]) => typeof value === "number" && Number.isFinite(value)).slice(0, 40))
      : undefined,
    delays: input.delays && typeof input.delays === "object" && !Array.isArray(input.delays)
      ? Object.fromEntries(Object.entries(input.delays).filter(([, value]) => typeof value === "number" && Number.isFinite(value)).slice(0, 20))
      : undefined,
    recentChanges: Array.isArray(input.recentChanges) ? input.recentChanges.slice(0, 20) : undefined,
    simulationRuns: Array.isArray(input.simulationRuns) ? input.simulationRuns.slice(0, 12) : undefined,
    history: normalizeHistory(input.history),
    nodes,
    edges,
    diagnostics,
  };
}

export function promptTypeForAction(action: InterventionAction): IntegratedAIPromptType | null {
  return action === "observe" ? null : action;
}

export function safeTargetIds(request: InterventionRequest, decision: InterventionDecision) {
  const validNodeIds = new Set(request.nodes.map((node) => node.id));
  const validLinkIds = new Set(request.edges.map((edge) => edge.id));
  return {
    targetNodeIds: uniqueIds(decision.targetNodeIds.filter((id) => validNodeIds.has(id))),
    targetLinkIds: uniqueIds(decision.targetLinkIds.filter((id) => validLinkIds.has(id))),
  };
}
