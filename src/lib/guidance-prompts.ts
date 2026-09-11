import type { InterventionDecision, InterventionDiagnostics, InterventionRequest } from "@/lib/intervention";

/**
 * Prompt construction for the integrated guide. The policy has already chosen
 * the rung and the allowed highlight set; this module only turns that decision
 * into a system/user message pair and parses the provider's structured reply.
 * It is pure and framework-free so it can be unit tested without a provider.
 */

export type GuidanceReply = {
  message: string;
  highlightNodeIds: string[];
  highlightLinkIds: string[];
};

/** Strict schema the provider must satisfy (OpenAI json_schema / Ollama format). */
export const GUIDANCE_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    message: { type: "string", description: "One or two short sentences of learner-facing guidance." },
    highlightNodeIds: { type: "array", items: { type: "string" }, description: "Node IDs from the allowed list to highlight. May be empty." },
    highlightLinkIds: { type: "array", items: { type: "string" }, description: "Link IDs from the allowed list to highlight. May be empty." },
  },
  required: ["message", "highlightNodeIds", "highlightLinkIds"],
  additionalProperties: false,
} as const;

export const GUIDANCE_SCHEMA_NAME = "guide_step";

type Rung = Exclude<InterventionDecision["action"], "observe">;

const RUNG_INSTRUCTIONS: Record<Rung, string> = {
  next_step: [
    "Rung: NEXT STEP. Tell the learner which part of the model to look at and what to check there.",
    "Name the approved target by its exact label. Describe what to check, not what the fix is.",
    "Do not say what to add, remove, connect, or write.",
  ].join(" "),
  targeted_hint: [
    "Rung: TARGETED HINT. The learner has already looked at this target and asked again.",
    "Say what is missing or wrong at the approved target and the kind of change that would address it.",
    "Never give the exact equation, value, variable name to reference, or the exact link to draw. Describe the relationship in words.",
  ].join(" "),
  explanation: [
    "Rung: EXPLANATION. Answer the learner's general Systems Thinking question briefly and specifically: if they ask for an example, give one short generic example (such as births and population, or a thermostat and room temperature), not a definition.",
    "Explain one concept only, in plain language, without referring to the learner's specific model elements and without describing the inventory task's own structure.",
  ].join(" "),
};

/**
 * Exemplars are templates: `{target}` is replaced with the approved target's
 * real label so a small model that echoes an example still names the right
 * element instead of one that exists only in the example.
 */
const RUNG_EXAMPLES: Record<Rung, Array<{ situation: string; reply: string }>> = {
  next_step: [
    { situation: "{target} is a stock with nothing flowing out of it.", reply: "Look at {target} and check whether anything is taking stock out of it over time, not just adding to it." },
    { situation: "{target} is a rate that nothing in the model feeds back to.", reply: "Look at {target} and check what information it currently reacts to when the stock drifts away from where you want it." },
    { situation: "The simulation shows {target} climbing without limit.", reply: "Compare what enters {target} with what leaves it each step and check whether anything ever slows the inflow down." },
  ],
  targeted_hint: [
    { situation: "Repeat request; {target} still has no outflow.", reply: "{target} only accumulates right now because nothing drains it, so the model needs a flow that represents stock leaving to meet demand." },
    { situation: "Repeat request; {target} does not depend on the gap between the stock and its goal.", reply: "{target} is currently fixed, so it cannot correct the stock; it should respond to how far the stock is from the level you are aiming for." },
    { situation: "Repeat request; {target} is a delay that no equation uses.", reply: "{target} is not influencing anything yet, so orders arrive instantly; the flow that brings stock in should be slowed by that delay." },
  ],
  explanation: [
    { situation: "Learner asks what a balancing loop is.", reply: "A balancing loop pushes a system back toward a goal: when something drifts too high the loop acts to lower it, and when it drifts too low the loop raises it." },
    { situation: "Learner asks why delays cause oscillation.", reply: "With a delay, corrections keep arriving after the problem has already changed, so the system tends to overshoot and then over-correct in the other direction." },
    { situation: "Learner asks for an example of a causal loop diagram.", reply: "A simple one is a thermostat: room temperature affects the heater output with a minus sign, and heater output affects room temperature with a plus sign, which together form a balancing loop." },
  ],
};

const SHARED_RULES = [
  "You are the integrated guide inside a Systems Dynamics modelling editor used in a learning study.",
  "Give exactly one step per reply. The learner can ask again for the next step. Never list multiple steps, never number steps, and never describe the finished model.",
  "Never reveal an answer key, the exact equation, the exact value, or the exact node or link to add. If the learner asks for the answer, give only the first next step.",
  "Use only the JSON context in the user message. Do not invent variables, links, equations, simulation results, or learner history.",
  "Reply with JSON matching the schema: message (at most 2 short sentences, plain text, no markdown, no greeting), highlightNodeIds and highlightLinkIds chosen only from the allowed lists (may be empty).",
];

function labelled(request: InterventionRequest, ids: string[], kind: "node" | "link") {
  if (kind === "node") return request.nodes.filter((node) => ids.includes(node.id)).map((node) => ({ id: node.id, label: node.label, kind: node.kind }));
  return request.edges.filter((edge) => ids.includes(edge.id)).map((edge) => ({ id: edge.id, from: edge.from, to: edge.to, kind: edge.kind, polarity: edge.polarity, label: edge.label }));
}

export function graphContextForPrompt(request: InterventionRequest, diagnostics: InterventionDiagnostics) {
  const nodes = request.nodes.map((node) => ({ id: node.id, label: node.label, kind: node.kind, equation: node.equation, initialValue: node.initialValue, units: node.units })).slice(0, 80);
  const edges = request.edges.map((edge) => ({ id: edge.id, from: edge.from, to: edge.to, kind: edge.kind, polarity: edge.polarity, label: edge.label, units: edge.units, equation: edge.equation })).slice(0, 160);
  return JSON.stringify({
    modelRevision: request.modelRevision ?? null,
    taskStage: request.taskStage ?? null,
    learnerPrediction: request.learnerPrediction ?? null,
    parameters: request.parameters ?? {},
    delays: request.delays ?? {},
    recentChanges: (request.recentChanges ?? []).slice(-10),
    simulationRuns: (request.simulationRuns ?? []).slice(-6),
    priorGuideTurns: (request.history ?? []).slice(-6).map((entry) => ({ promptType: entry.promptType, targetNodeIds: entry.targetNodeIds, targetLinkIds: entry.targetLinkIds })),
    nodes,
    edges,
    diagnostics: diagnostics.map((diagnostic) => ({ code: diagnostic.code, severity: diagnostic.severity, message: diagnostic.message, nodeIds: diagnostic.nodeIds, linkIds: diagnostic.linkIds })),
    selectedNodeId: request.selectedNodeId ?? null,
    learnerQuestion: request.question ?? null,
  });
}

export type GuidancePromptOptions = {
  /** Set on the retry after a rejected reply; names the rule that was broken. */
  strictReason?: string;
};

export function buildGuidancePrompt(request: InterventionRequest, decision: InterventionDecision, diagnostics: InterventionDiagnostics, options: GuidancePromptOptions = {}): { system: string; user: string } {
  const rung = decision.action as Rung;
  const isExplanation = rung === "explanation";
  const approvedTargets = isExplanation ? { nodes: [], links: [] } : { nodes: labelled(request, decision.targetNodeIds, "node"), links: labelled(request, decision.targetLinkIds, "link") };
  const allowed = isExplanation ? { nodes: [], links: [] } : { nodes: labelled(request, decision.allowedNodeIds, "node"), links: labelled(request, decision.allowedLinkIds, "link") };
  const targetLabel = approvedTargets.nodes[0]?.label ?? approvedTargets.links[0]?.label ?? "this part of the model";
  const fill = (text: string) => text.replaceAll("{target}", targetLabel);
  const examples = RUNG_EXAMPLES[rung].map((example, index) => `Example ${index + 1}. Situation: ${fill(example.situation)} Reply message: "${fill(example.reply)}"`).join("\n");
  const hasTargets = approvedTargets.nodes.length > 0 || approvedTargets.links.length > 0;
  const situation = !isExplanation && decision.focus
    ? `This learner's actual situation (${decision.focus.severity}): ${decision.focus.message} Your step must address this situation and nothing else; do not reuse an example's situation if it does not match.${hasTargets ? "" : " No existing element is the target here: something is missing from the model as a whole, so ask the learner to look at their diagram and consider what it does not yet represent. Never tell them to look at an element that does not exist."}`
    : !isExplanation
      ? "No structural issue was detected. Your step should invite the learner to check the behaviour their loop produces (which way it pushes the system) or what the task still needs."
      : null;

  const system = [
    ...SHARED_RULES,
    RUNG_INSTRUCTIONS[rung],
    `Approved targets (mention at least one by its exact label, written exactly as given even if it is a placeholder such as "New stock", unless this is an explanation): ${JSON.stringify(approvedTargets)}`,
    `Allowed highlight IDs (the only IDs you may return): ${JSON.stringify({ nodes: allowed.nodes.map((node) => node.id), links: allowed.links.map((link) => link.id) })}`,
    ...(situation ? [situation] : []),
    `Examples of the expected tone and scope for this rung (do not copy their wording; write about this learner's model):\n${examples}`,
    ...(request.question ? [isExplanation ? `The learner asked: "${request.question}". Answer exactly this question.` : `The learner asked: "${request.question}". Your one step must respond to this question directly${hasTargets ? ", using the approved target" : ""}.`] : []),
    ...(options.strictReason ? [`Your previous reply was rejected because: ${options.strictReason}. Reply again and follow every rule exactly; keep it to one short sentence if needed.`] : []),
  ].join("\n\n");

  return { system, user: graphContextForPrompt(request, diagnostics) };
}

function stringList(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim()).slice(0, 8) : [];
}

/** Parses the provider's JSON reply; tolerates code fences and stray prose around the object. */
export function parseGuidanceReply(text: string): GuidanceReply | null {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const candidates = [trimmed];
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
      const record = parsed as Record<string, unknown>;
      if (typeof record.message !== "string" || !record.message.trim()) continue;
      return { message: record.message.trim(), highlightNodeIds: stringList(record.highlightNodeIds), highlightLinkIds: stringList(record.highlightLinkIds) };
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

/** Keeps only highlight IDs the policy allowed; falls back to the approved targets when the provider returned none. */
export function scopeHighlights(reply: GuidanceReply, decision: InterventionDecision) {
  const allowedNodes = new Set(decision.allowedNodeIds);
  const allowedLinks = new Set(decision.allowedLinkIds);
  const highlightNodeIds = [...new Set(reply.highlightNodeIds.filter((id) => allowedNodes.has(id)))].slice(0, 6);
  const highlightLinkIds = [...new Set(reply.highlightLinkIds.filter((id) => allowedLinks.has(id)))].slice(0, 6);
  if (!highlightNodeIds.length && !highlightLinkIds.length) {
    return { highlightNodeIds: decision.targetNodeIds.slice(0, 6), highlightLinkIds: decision.targetLinkIds.slice(0, 6) };
  }
  return { highlightNodeIds, highlightLinkIds };
}
