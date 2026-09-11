import { NextResponse } from "next/server";

import { phraseWithProvider } from "@/lib/ai-provider";
import { getGraphDiagnostics, graphContextForPrompt, isDirectAnswerRequest, normalizeInterventionRequest, promptTypeForAction, safeTargetIds, chooseIntervention, type InterventionDecision, type InterventionDiagnostics, type InterventionRequest } from "@/lib/intervention";
import { MAX_DIAGNOSTICS, sortDiagnostics } from "@/lib/model-diagnostics";
import { diagnoseTask } from "@/lib/task-keys";

export const runtime = "nodejs";

function actionInstruction(action: InterventionDecision["action"]) {
  return {
    metacognitive_prompt: "Ask one reflective question that helps the learner inspect their own reasoning.",
    socratic_question: "Write exactly one concrete, answerable Systems Dynamics question ending with a question mark. Do not state the answer.",
    targeted_hint: "Write one narrow hint pointing to the supplied model issue. Do not provide the complete answer.",
    explanation: "Answer the learner's general Systems Thinking question briefly. Explain one concept only, and do not solve the current system diagram.",
    observe: "Return no learner-facing message.",
  }[action];
}

/**
 * The server is the authority on diagnostics: generic checks and task-key
 * checks are recomputed here. The client may only contribute simulation-run
 * errors, which depend on a run the server did not perform.
 */
function collectDiagnostics(input: InterventionRequest): InterventionDiagnostics {
  const runErrors = (input.diagnostics ?? []).filter((diagnostic) => diagnostic.code === "simulation_error");
  const merged = [...getGraphDiagnostics(input.nodes, input.edges), ...diagnoseTask(input.taskVersion, input.nodes, input.edges), ...runErrors];
  return sortDiagnostics(merged).slice(0, MAX_DIAGNOSTICS);
}

function buildPrompt(request: InterventionRequest, decision: InterventionDecision, diagnostics: InterventionDiagnostics): { system: string; user: string } {
  const approvedTargets = request.nodes
    .filter((node) => decision.targetNodeIds.includes(node.id))
    .map((node) => ({ id: node.id, label: node.label, kind: node.kind }));
  const approvedLinks = request.edges
    .filter((edge) => decision.targetLinkIds.includes(edge.id))
    .map((edge) => ({ id: edge.id, from: edge.from, to: edge.to, kind: edge.kind, polarity: edge.polarity, label: edge.label }));
  const system = [
    "You are a concise Systems Dynamics learning assistant inside a modelling editor.",
    `Approved prompt type: ${decision.action}. ${actionInstruction(decision.action)}`,
    `Approved targets: ${JSON.stringify({ nodes: decision.action === "explanation" ? [] : approvedTargets, links: decision.action === "explanation" ? [] : approvedLinks })}. If a target is supplied, mention its exact label. Only refer to these targets or the supplied issue.`,
    "Use only the JSON context supplied by the user message. Do not invent variables, links, equations, or learner history.",
    "Never provide a full solution, answer key, exact required node/link/equation, or step-by-step completion of the diagram. Give one useful idea at a time. If the learner asks for the answer key, ask one Socratic question instead. You may answer general conceptual questions that are not requests for the diagram's answer.",
    "Return plain text only, in at most 2 short sentences. No greeting, markdown, complete model, or generic motivational speech.",
  ].join("\n\n");
  return { system, user: graphContextForPrompt(request, diagnostics) };
}

function isSafePhrase(message: string, action: InterventionDecision["action"], request: InterventionRequest, decision: InterventionDecision) {
  if (message.length > 420 || message.split(/\s+/).length > 60) return false;
  if (message.includes("```") || /\b(?:complete model|whole model|answer key|correct answer|final answer|the answer is|for example|e\.g\.|here is)\b/i.test(message)) return false;
  if (message.split(/[.!?]+/).map((part) => part.trim()).filter(Boolean).length > 2) return false;
  if (action === "explanation" && isDirectAnswerRequest(request.question)) return false;
  if ((action === "socratic_question" || action === "metacognitive_prompt") && !message.trim().endsWith("?")) return false;
  if ((action === "socratic_question" || action === "metacognitive_prompt") && (message.match(/\?/g) ?? []).length !== 1) return false;
  const targetLabels = request.nodes
    .filter((node) => decision.targetNodeIds.includes(node.id))
    .map((node) => node.label.trim().toLowerCase())
    .filter(Boolean);
  if (action !== "explanation" && targetLabels.length && !targetLabels.some((label) => message.toLowerCase().includes(label))) return false;
  return true;
}

export async function POST(request: Request) {
  let input: InterventionRequest | null = null;
  try {
    input = normalizeInterventionRequest(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid intervention request" }, { status: 400 });
  }
  if (!input) return NextResponse.json({ error: "Invalid intervention request" }, { status: 400 });
  if (input.condition !== "integrated_ai") return NextResponse.json({ error: "Integrated AI is not enabled for this condition" }, { status: 403 });

  const diagnostics = collectDiagnostics(input);
  const decision = chooseIntervention({ ...input, diagnostics });
  const scopedDecision = { ...decision, ...safeTargetIds(input, decision) };
  if (scopedDecision.action === "observe") {
    return NextResponse.json({ decision: scopedDecision, message: null, source: "policy", targetNodeIds: scopedDecision.targetNodeIds, targetLinkIds: scopedDecision.targetLinkIds, promptType: null });
  }

  const prompt = buildPrompt(input, scopedDecision, diagnostics);
  const phrased = await phraseWithProvider({ ...prompt, format: { type: "text" }, maxTokens: 120 });
  if (phrased.ok && isSafePhrase(phrased.text, scopedDecision.action, input, scopedDecision)) {
    return NextResponse.json({ decision: scopedDecision, message: phrased.text, source: phrased.provider, model: phrased.model, targetNodeIds: scopedDecision.targetNodeIds, targetLinkIds: scopedDecision.targetLinkIds, promptType: promptTypeForAction(scopedDecision.action) });
  }

  // Neutral error only: no rule-based substitute message reaches the learner.
  return NextResponse.json({ error: "Integrated AI is unavailable. Check the guide configuration and try again.", code: "AI_UNAVAILABLE" }, { status: 503 });
}
