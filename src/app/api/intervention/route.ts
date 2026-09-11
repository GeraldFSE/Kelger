import { NextResponse } from "next/server";

import { phraseWithProvider, type PhrasingResult } from "@/lib/ai-provider";
import { checkGuidance, type GuardResult } from "@/lib/guidance-guard";
import { buildGuidancePrompt, GUIDANCE_RESPONSE_SCHEMA, GUIDANCE_SCHEMA_NAME, parseGuidanceReply, scopeHighlights, type GuidanceReply } from "@/lib/guidance-prompts";
import { getGraphDiagnostics, normalizeInterventionRequest, promptTypeForAction, safeTargetIds, chooseIntervention, type InterventionDecision, type InterventionDiagnostics, type InterventionRequest } from "@/lib/intervention";
import { MAX_DIAGNOSTICS, sortDiagnostics } from "@/lib/model-diagnostics";
import { diagnoseTask, taskLeakPatterns } from "@/lib/task-keys";

export const runtime = "nodejs";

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

type Attempt =
  | { ok: true; reply: GuidanceReply; phrased: Extract<PhrasingResult, { ok: true }> }
  | { ok: false; stage: "provider" | "parse" | "guard"; detail: string };

async function attemptGuidance(input: InterventionRequest, decision: InterventionDecision, diagnostics: InterventionDiagnostics, strictReason?: string): Promise<Attempt> {
  const prompt = buildGuidancePrompt(input, decision, diagnostics, { strictReason });
  const phrased = await phraseWithProvider({ ...prompt, format: { type: "json", name: GUIDANCE_SCHEMA_NAME, schema: GUIDANCE_RESPONSE_SCHEMA }, maxTokens: 220 });
  if (!phrased.ok) return { ok: false, stage: "provider", detail: phrased.reason };
  const reply = parseGuidanceReply(phrased.text);
  if (!reply) return { ok: false, stage: "parse", detail: "the reply was not valid JSON with a message field" };
  const guard: GuardResult = checkGuidance(reply.message, input, decision, taskLeakPatterns(input.taskVersion, input.nodes));
  if (!guard.ok) return { ok: false, stage: "guard", detail: guard.detail };
  return { ok: true, reply, phrased };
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
  const scopedDecision: InterventionDecision = { ...decision, ...safeTargetIds(input, decision) };
  if (scopedDecision.action === "observe") {
    return NextResponse.json({ decision: scopedDecision, message: null, source: "policy", targetNodeIds: scopedDecision.targetNodeIds, targetLinkIds: scopedDecision.targetLinkIds, highlightNodeIds: [], highlightLinkIds: [], promptType: null });
  }

  // One stricter retry when the first reply breaks a rule; provider outages are not retried.
  let attempt = await attemptGuidance(input, scopedDecision, diagnostics);
  if (!attempt.ok && attempt.stage !== "provider") {
    attempt = await attemptGuidance(input, scopedDecision, diagnostics, attempt.detail);
  }

  if (attempt.ok) {
    const highlights = scopeHighlights(attempt.reply, scopedDecision);
    return NextResponse.json({
      decision: scopedDecision,
      message: attempt.reply.message,
      source: attempt.phrased.provider,
      model: attempt.phrased.model,
      targetNodeIds: scopedDecision.targetNodeIds,
      targetLinkIds: scopedDecision.targetLinkIds,
      ...highlights,
      promptType: promptTypeForAction(scopedDecision.action),
    });
  }

  // Neutral error only: no rule-based substitute message reaches the learner.
  return NextResponse.json({ error: "Integrated AI is unavailable. Check the guide configuration and try again.", code: "AI_UNAVAILABLE", stage: attempt.stage }, { status: 503 });
}
