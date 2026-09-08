import { NextResponse } from "next/server";

import { DEFAULT_OLLAMA_MODEL, getGraphDiagnostics, graphContextForPrompt, isDirectAnswerRequest, normalizeInterventionRequest, promptTypeForAction, safeTargetIds, chooseIntervention, type InterventionDecision, type InterventionRequest } from "@/lib/intervention";

export const runtime = "nodejs";

function ollamaUrl() {
  return (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
}

function ollamaModel() {
  return process.env.OLLAMA_MODEL?.trim() || DEFAULT_OLLAMA_MODEL;
}

function actionInstruction(action: InterventionDecision["action"]) {
  return {
    metacognitive_prompt: "Ask one reflective question that helps the learner inspect their own reasoning.",
    socratic_question: "Write exactly one concrete, answerable Systems Dynamics question ending with a question mark. Do not state the answer.",
    targeted_hint: "Write one narrow hint pointing to the supplied model issue. Do not provide the complete answer.",
    explanation: "Answer the learner's general Systems Thinking question briefly. Explain one concept only, and do not solve the current system diagram.",
    observe: "Return no learner-facing message.",
  }[action];
}

function buildPrompt(request: InterventionRequest, decision: InterventionDecision, diagnostics: ReturnType<typeof getGraphDiagnostics>) {
  const approvedTargets = request.nodes
    .filter((node) => decision.targetNodeIds.includes(node.id))
    .map((node) => ({ id: node.id, label: node.label, kind: node.kind }));
  const approvedLinks = request.edges
    .filter((edge) => decision.targetLinkIds.includes(edge.id))
    .map((edge) => ({ id: edge.id, from: edge.from, to: edge.to, kind: edge.kind, polarity: edge.polarity, label: edge.label }));
  return [
    "You are a concise Systems Dynamics learning assistant inside a modelling editor.",
    `Approved prompt type: ${decision.action}. ${actionInstruction(decision.action)}`,
    `Approved targets: ${JSON.stringify({ nodes: decision.action === "explanation" ? [] : approvedTargets, links: decision.action === "explanation" ? [] : approvedLinks })}. If a target is supplied, mention its exact label. Only refer to these targets or the supplied issue.`,
    "Use only the JSON context below. Do not invent variables, links, equations, or learner history.",
    "Never provide a full solution, answer key, exact required node/link/equation, or step-by-step completion of the diagram. Give one useful idea at a time. If the learner asks for the answer key, ask one Socratic question instead. You may answer general conceptual questions that are not requests for the diagram's answer.",
    "Return plain text only, in at most 2 short sentences. No greeting, markdown, complete model, or generic motivational speech.",
    graphContextForPrompt(request, diagnostics),
  ].join("\n\n");
}

async function phraseWithOllama(request: InterventionRequest, decision: InterventionDecision, diagnostics: ReturnType<typeof getGraphDiagnostics>) {
  const timeoutMs = Number.parseInt(process.env.OLLAMA_TIMEOUT_MS || "20000", 10);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number.isFinite(timeoutMs) ? Math.max(3000, Math.min(timeoutMs, 60000)) : 20000);
  try {
    const response = await fetch(`${ollamaUrl()}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: ollamaModel(),
        prompt: buildPrompt(request, decision, diagnostics),
        stream: false,
        keep_alive: "5m",
        options: { temperature: 0.2, top_p: 0.8, num_predict: 120 },
      }),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const payload = await response.json() as { response?: unknown };
    if (typeof payload.response !== "string" || !payload.response.trim()) return null;
    return payload.response.trim().replace(/^['"]|['"]$/g, "");
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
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

  const diagnostics = input.diagnostics ?? getGraphDiagnostics(input.nodes, input.edges);
  const decision = chooseIntervention({ ...input, diagnostics });
  const scopedDecision = { ...decision, ...safeTargetIds(input, decision) };
  if (scopedDecision.action === "observe") {
    return NextResponse.json({ decision: scopedDecision, message: null, source: "policy", targetNodeIds: scopedDecision.targetNodeIds, targetLinkIds: scopedDecision.targetLinkIds, promptType: null });
  }

  const ollamaMessage = await phraseWithOllama(input, scopedDecision, diagnostics);
  if (ollamaMessage && isSafePhrase(ollamaMessage, scopedDecision.action, input, scopedDecision)) {
    return NextResponse.json({ decision: scopedDecision, message: ollamaMessage, source: "ollama", model: ollamaModel(), targetNodeIds: scopedDecision.targetNodeIds, targetLinkIds: scopedDecision.targetLinkIds, promptType: promptTypeForAction(scopedDecision.action) });
  }

  return NextResponse.json({ error: "Integrated AI is unavailable. Start Ollama and try again.", code: "AI_UNAVAILABLE" }, { status: 503 });
}
