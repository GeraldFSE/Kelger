import type { GraphEdge, GraphNode } from "@/lib/demo-model";

export type StudyCondition = "conventional" | "reactive" | "autonomous";
export type InterventionTrigger = "request" | "model_change" | "idle" | "simulation";
export type InterventionAction = "observe" | "metacognitive_prompt" | "socratic_question" | "targeted_hint" | "explanation" | "direct_correction";

export type InterventionDiagnostics = {
  errors: string[];
  warnings: string[];
};

export type InterventionRequest = {
  sessionId: string;
  condition: StudyCondition;
  trigger: InterventionTrigger;
  question?: string;
  inactivityMs?: number;
  selectedNodeId?: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  diagnostics?: InterventionDiagnostics;
};

export type InterventionDecision = {
  action: InterventionAction;
  targetIds: string[];
  reasonCodes: string[];
  cooldownMs: number;
  policyVersion: string;
};

export type InterventionResponse = {
  decision: InterventionDecision;
  message: string | null;
  source: "ollama" | "fallback" | "policy";
  model?: string;
  notice?: string;
};

export const INTERVENTION_LADDER: readonly InterventionAction[] = [
  "observe",
  "metacognitive_prompt",
  "socratic_question",
  "targeted_hint",
  "explanation",
  "direct_correction",
] as const;

export const POLICY_VERSION = "local-rules-v1";
export const DEFAULT_OLLAMA_MODEL = "llama3.2:latest";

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
  }

  return { errors: errors.slice(0, 8), warnings: warnings.slice(0, 8) };
}

function selectedTargets(request: InterventionRequest, diagnostics: InterventionDiagnostics) {
  if (request.selectedNodeId && request.nodes.some((node) => node.id === request.selectedNodeId)) return [request.selectedNodeId];
  if (diagnostics.errors.length) {
    const error = diagnostics.errors[0].toLowerCase();
    const target = request.nodes.find((node) => error.includes(node.label.toLowerCase()));
    if (target) return [target.id];
  }
  return request.nodes.slice(0, 1).map((node) => node.id);
}

export function chooseIntervention(request: InterventionRequest): InterventionDecision {
  const diagnostics = request.diagnostics ?? getGraphDiagnostics(request.nodes, request.edges);
  const targetIds = selectedTargets(request, diagnostics);
  const inactivityMs = request.inactivityMs ?? 0;
  const hasErrors = diagnostics.errors.length > 0;
  const policyBase = { targetIds, cooldownMs: 15000, policyVersion: POLICY_VERSION };

  if (request.condition === "conventional") {
    return { ...policyBase, action: "observe", reasonCodes: ["conventional_condition"] };
  }

  if (request.trigger === "request") {
    if (request.condition === "reactive" && !request.question?.trim()) {
      return { ...policyBase, action: "targeted_hint", reasonCodes: ["explicit_hint_request"] };
    }
    if (hasErrors) {
      return { ...policyBase, action: "targeted_hint", reasonCodes: ["explicit_request", "diagnostic_present"] };
    }
    return { ...policyBase, action: "socratic_question", reasonCodes: ["explicit_request"] };
  }

  if (request.condition === "reactive") {
    return { ...policyBase, action: "observe", reasonCodes: ["reactive_waits_for_request"] };
  }

  if (request.trigger === "simulation" && hasErrors) {
    return { ...policyBase, action: "targeted_hint", reasonCodes: ["simulation_error", "autonomous_evaluation"] };
  }
  if (hasErrors && inactivityMs >= 30000) {
    return { ...policyBase, action: "explanation", reasonCodes: ["persistent_diagnostic", "possible_impasse"] };
  }
  if (hasErrors && inactivityMs >= 8000) {
    return { ...policyBase, action: "targeted_hint", reasonCodes: ["diagnostic_present", "possible_impasse"] };
  }
  if (request.trigger === "idle" && inactivityMs >= 12000 && request.nodes.length >= 2) {
    return { ...policyBase, action: "metacognitive_prompt", reasonCodes: ["possible_impasse", "no_recent_progress"] };
  }

  return { ...policyBase, action: "observe", reasonCodes: ["productive_work_possible", "no_intervention_evidence"] };
}

export function normalizeInterventionRequest(value: unknown): InterventionRequest | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const input = value as Partial<InterventionRequest>;
  if (typeof input.sessionId !== "string" || !input.sessionId.trim()) return null;
  if (input.condition !== "conventional" && input.condition !== "reactive" && input.condition !== "autonomous") return null;
  if (input.trigger !== "request" && input.trigger !== "model_change" && input.trigger !== "idle" && input.trigger !== "simulation") return null;
  if (!Array.isArray(input.nodes) || !Array.isArray(input.edges)) return null;
  const question = typeof input.question === "string" ? input.question.trim().slice(0, 1000) : undefined;
  const inactivityMs = typeof input.inactivityMs === "number" && Number.isFinite(input.inactivityMs) ? Math.max(0, Math.min(input.inactivityMs, 300000)) : 0;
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
    inactivityMs,
    selectedNodeId: typeof input.selectedNodeId === "string" ? input.selectedNodeId.slice(0, 120) : undefined,
    nodes,
    edges,
    diagnostics,
  };
}

export function graphContextForPrompt(request: InterventionRequest, diagnostics: InterventionDiagnostics) {
  const nodes = request.nodes.map((node) => ({ id: node.id, label: node.label, kind: node.kind, equation: node.equation, initialValue: node.initialValue })).slice(0, 80);
  const edges = request.edges.map((edge) => ({ from: edge.from, to: edge.to, polarity: edge.polarity, label: edge.label })).slice(0, 160);
  return JSON.stringify({ nodes, edges, diagnostics, selectedNodeId: request.selectedNodeId, learnerQuestion: request.question ?? null });
}

export function fallbackInterventionMessage(request: InterventionRequest, decision: InterventionDecision, diagnostics: InterventionDiagnostics) {
  const target = request.nodes.find((node) => node.id === decision.targetIds[0]);
  const targetLabel = target?.label || "this part of the model";
  if (decision.action === "metacognitive_prompt") return `What part of ${targetLabel} is still unexplained, and what relationship would make that behaviour visible?`;
  if (decision.action === "socratic_question") return request.question?.trim() ? `Looking at ${targetLabel}, what would you expect to change first, and why?` : `What would change in ${targetLabel} if the variable feeding it increased?`;
  if (decision.action === "explanation") return diagnostics.errors[0] ? `${diagnostics.errors[0]}. Check the relevant element and revise it before trusting the model's behaviour.` : `A model is easier to trust when its structure and behaviour explain one another. Inspect ${targetLabel} and connect the next causal step.`;
  if (decision.action === "targeted_hint") return diagnostics.errors[0] ? `Look at ${targetLabel}: ${diagnostics.errors[0].toLowerCase()}. Fix that local issue, then run the model again.` : `Look closely at ${targetLabel} and the arrow connected to it. What relationship is missing?`;
  return null;
}

export function safeTargetIds(request: InterventionRequest, decision: InterventionDecision) {
  const validIds = new Set(request.nodes.map((node) => node.id));
  return uniqueIds(decision.targetIds.filter((id) => validIds.has(id)));
}
