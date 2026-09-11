import type { GraphEdge, GraphNode } from "@/lib/demo-model";

export type StudyCondition = "no_ai" | "external_ai" | "integrated_ai";
export type InterventionTrigger = "request" | "simulation";
export type InterventionAction = "observe" | "metacognitive_prompt" | "socratic_question" | "targeted_hint" | "explanation";
export type IntegratedAIPromptType = "metacognitive" | "socratic" | "targeted_hint" | "explanation";

export type InterventionDiagnostics = {
  errors: string[];
  warnings: string[];
};

export type InterventionRequest = {
  sessionId: string;
  condition: StudyCondition;
  trigger: InterventionTrigger;
  question?: string;
  selectedNodeId?: string;
  modelRevision?: number;
  taskStage?: string;
  learnerPrediction?: string;
  parameters?: Record<string, number>;
  delays?: Record<string, number>;
  recentChanges?: Array<Record<string, unknown>>;
  simulationRuns?: Array<Record<string, unknown>>;
  nodes: GraphNode[];
  edges: GraphEdge[];
  diagnostics?: InterventionDiagnostics;
};

export type InterventionDecision = {
  action: InterventionAction;
  targetNodeIds: string[];
  targetLinkIds: string[];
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
  targetNodeIds?: string[];
  targetLinkIds?: string[];
  promptType?: IntegratedAIPromptType | null;
  /** Provider model identifier, for the study trace. Absent when source is "policy". */
  model?: string;
  notice?: string;
};

export const INTERVENTION_LADDER: readonly InterventionAction[] = [
  "observe",
  "metacognitive_prompt",
  "socratic_question",
  "targeted_hint",
] as const;

export const POLICY_VERSION = "local-rules-v1";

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

export function isConceptualQuestion(question?: string) {
  const trimmed = question?.trim();
  if (!trimmed || isDirectAnswerRequest(trimmed)) return false;
  return trimmed.includes("?") || /^(?:what|why|how|explain|define|can|could|is|are|does|do)\b/i.test(trimmed);
}

function uniqueIds(ids: string[]) {
  return [...new Set(ids.filter(Boolean))].slice(0, 3);
}

export function getGraphDiagnostics(nodes: GraphNode[], edges: GraphEdge[]): InterventionDiagnostics {
  const errors: string[] = [];
  const warnings: string[] = [];
  const nodeIds = new Set(nodes.map((node) => node.id));
  const connectedIds = new Set(edges.flatMap((edge) => [edge.from, edge.to]));

  for (const node of nodes) {
    if (!node.label.trim()) errors.push(`${node.kind} is missing a label`);
    if (node.kind === "stock" && node.initialValue === undefined && !node.value?.trim()) errors.push(`${node.label || "Stock"} has no initial level`);
    if (node.kind === "flow" && !node.equation?.trim() && !node.value?.trim()) errors.push(`${node.label || "Flow"} has no equation`);
    if (nodes.length > 1 && !connectedIds.has(node.id)) warnings.push(`${node.label || "This element"} is disconnected from the model`);
  }

  for (const edge of edges) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) errors.push("An arrow points to a missing node");
    if (edge.kind === "flow") {
      if (!edge.label?.trim()) errors.push("A flow connection is missing a name");
      if (!edge.equation?.trim()) errors.push(`${edge.label || "Flow"} has no rate equation`);
    }
  }

  return { errors: errors.slice(0, 8), warnings: warnings.slice(0, 8) };
}

function selectedTargets(request: InterventionRequest, diagnostics: InterventionDiagnostics) {
  if (request.selectedNodeId && request.nodes.some((node) => node.id === request.selectedNodeId)) return { nodeIds: [request.selectedNodeId], linkIds: [] };
  if (diagnostics.errors.length) {
    const error = diagnostics.errors[0].toLowerCase();
    const target = request.nodes.find((node) => error.includes(node.label.toLowerCase()));
    if (target) return { nodeIds: [target.id], linkIds: [] };
  }
  return { nodeIds: request.nodes.slice(0, 1).map((node) => node.id), linkIds: [] };
}

export function chooseIntervention(request: InterventionRequest): InterventionDecision {
  const diagnostics = request.diagnostics ?? getGraphDiagnostics(request.nodes, request.edges);
  const targets = selectedTargets(request, diagnostics);
  const hasErrors = diagnostics.errors.length > 0;
  const policyBase = { targetNodeIds: targets.nodeIds, targetLinkIds: targets.linkIds, cooldownMs: 0, policyVersion: POLICY_VERSION };

  if (request.condition !== "integrated_ai") {
    return { ...policyBase, action: "observe", reasonCodes: ["integrated_ai_only"] };
  }

  if (request.trigger === "request") {
    if (isDirectAnswerRequest(request.question)) {
      return { ...policyBase, action: "socratic_question", reasonCodes: ["direct_answer_request", "one_step_guardrail"] };
    }
    if (isConceptualQuestion(request.question)) {
      return { ...policyBase, targetNodeIds: [], targetLinkIds: [], action: "explanation", reasonCodes: ["conceptual_question", "answer_key_boundary"] };
    }
    if (hasErrors) {
      return { ...policyBase, action: "targeted_hint", reasonCodes: ["explicit_request", "diagnostic_present"] };
    }
    return { ...policyBase, action: "socratic_question", reasonCodes: ["explicit_request"] };
  }

  if (request.trigger === "simulation" && hasErrors) {
    return { ...policyBase, action: "targeted_hint", reasonCodes: ["simulation_error", "integrated_context"] };
  }

  return { ...policyBase, action: "metacognitive_prompt", reasonCodes: ["simulation_complete", "integrated_context"] };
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
  const diagnostics = input.diagnostics && typeof input.diagnostics === "object"
    ? {
      errors: Array.isArray(input.diagnostics.errors) ? input.diagnostics.errors.filter((item): item is string => typeof item === "string").slice(0, 8) : [],
      warnings: Array.isArray(input.diagnostics.warnings) ? input.diagnostics.warnings.filter((item): item is string => typeof item === "string").slice(0, 8) : [],
    }
    : undefined;

  return {
    sessionId: input.sessionId.trim().slice(0, 120),
    condition: input.condition,
    trigger: input.trigger,
    question,
    selectedNodeId: typeof input.selectedNodeId === "string" ? input.selectedNodeId.slice(0, 120) : undefined,
    modelRevision: typeof input.modelRevision === "number" && Number.isFinite(input.modelRevision) ? Math.max(0, Math.round(input.modelRevision)) : undefined,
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
    nodes,
    edges,
    diagnostics,
  };
}

export function graphContextForPrompt(request: InterventionRequest, diagnostics: InterventionDiagnostics) {
  const nodes = request.nodes.map((node) => ({ id: node.id, label: node.label, kind: node.kind, equation: node.equation, initialValue: node.initialValue })).slice(0, 80);
  const edges = request.edges.map((edge) => ({ from: edge.from, to: edge.to, kind: edge.kind, polarity: edge.polarity, label: edge.label, units: edge.units, equation: edge.equation })).slice(0, 160);
  return JSON.stringify({
    modelRevision: request.modelRevision ?? null,
    taskStage: request.taskStage ?? null,
    learnerPrediction: request.learnerPrediction ?? null,
    parameters: request.parameters ?? {},
    delays: request.delays ?? {},
    recentChanges: request.recentChanges ?? [],
    simulationRuns: request.simulationRuns ?? [],
    nodes,
    edges,
    diagnostics,
    selectedNodeId: request.selectedNodeId,
    learnerQuestion: request.question ?? null,
  });
}

export function promptTypeForAction(action: InterventionAction): IntegratedAIPromptType | null {
  if (action === "metacognitive_prompt") return "metacognitive";
  if (action === "socratic_question") return "socratic";
  if (action === "targeted_hint") return "targeted_hint";
  if (action === "explanation") return "explanation";
  return null;
}

export function safeTargetIds(request: InterventionRequest, decision: InterventionDecision) {
  const validNodeIds = new Set(request.nodes.map((node) => node.id));
  const validLinkIds = new Set(request.edges.map((edge) => edge.id));
  return {
    targetNodeIds: uniqueIds(decision.targetNodeIds.filter((id) => validNodeIds.has(id))),
    targetLinkIds: uniqueIds(decision.targetLinkIds.filter((id) => validLinkIds.has(id))),
  };
}
