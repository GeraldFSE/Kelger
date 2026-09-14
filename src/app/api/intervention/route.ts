import { NextResponse } from "next/server";

import { phraseWithProvider } from "@/lib/ai-provider";
import { filterHighlightIds, normalizeGuideRequest, type GuideErrorResponse, type GuideRequest, type GuideResponse } from "@/lib/guide";
import { checkLeak } from "@/lib/guide-leak";
import { buildGuideMessages, GUIDE_RESPONSE_SCHEMA, GUIDE_SCHEMA_NAME, parseGuideReply } from "@/lib/guide-prompt";
import { diagnoseModel, MAX_DIAGNOSTICS, sortDiagnostics, type Diagnostic } from "@/lib/model-diagnostics";
import { diagnoseTask, taskLeakPatterns } from "@/lib/task-keys";

export const runtime = "nodejs";

export const GUIDE_TEMPERATURE = 0.3;

/**
 * MVP guide route: question + chat history + live model in, one message and
 * the IDs it is about out. The server recomputes diagnostics (generic and
 * task-key) so the model reads facts it did not have to infer; the client may
 * only contribute simulation-run errors.
 */
function collectDiagnostics(input: GuideRequest): Diagnostic[] {
  const runErrors = (input.diagnostics ?? []).filter((diagnostic) => diagnostic.code === "simulation_error");
  return sortDiagnostics([...diagnoseModel(input.nodes, input.edges), ...diagnoseTask(input.taskVersion, input.nodes, input.edges), ...runErrors]).slice(0, MAX_DIAGNOSTICS);
}

function unavailable(stage: GuideErrorResponse["stage"], detail: string, provider?: { provider: string | null; model: string | null; status?: number }) {
  // The learner sees a neutral card; the reason goes to the server console so a developer can tell timeout from rate limit from leak.
  console.warn(`[guide] unavailable stage=${stage} detail=${detail}${provider?.provider ? ` provider=${provider.provider}/${provider.model}` : ""}${provider?.status ? ` status=${provider.status}` : ""}`);
  const body: GuideErrorResponse = { error: "Integrated AI is unavailable. Check the guide configuration and try again.", code: "AI_UNAVAILABLE", stage, detail };
  return NextResponse.json(body, { status: 503 });
}

export async function POST(request: Request) {
  let input: GuideRequest | null = null;
  try {
    input = normalizeGuideRequest(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid guide request" }, { status: 400 });
  }
  if (!input) return NextResponse.json({ error: "Invalid guide request" }, { status: 400 });
  if (input.condition !== "integrated_ai") return NextResponse.json({ error: "Integrated AI is not enabled for this condition" }, { status: 403 });

  const diagnostics = collectDiagnostics(input);
  const phrased = await phraseWithProvider({
    messages: buildGuideMessages(input, diagnostics),
    format: { type: "json", name: GUIDE_SCHEMA_NAME, schema: GUIDE_RESPONSE_SCHEMA },
    maxTokens: 260,
    // A little sampling keeps follow-up replies from restating the previous one; 0 is used only by `pnpm eval`.
    temperature: GUIDE_TEMPERATURE,
  });
  if (!phrased.ok) return unavailable("provider", phrased.reason, phrased);

  const reply = parseGuideReply(phrased.text);
  if (!reply) return unavailable("parse", "the reply was not valid JSON with a message field");

  // No retry: a leak is treated as unavailable so no substitute text reaches the learner.
  const leak = checkLeak(reply.message, taskLeakPatterns(input.taskVersion, input.nodes));
  if (!leak.ok) return unavailable("guard", leak.detail);

  const body: GuideResponse = {
    message: reply.message,
    ...filterHighlightIds([...reply.highlightNodeIds, ...reply.highlightLinkIds], input.nodes, input.edges),
    source: phrased.provider,
    model: phrased.model,
  };
  return NextResponse.json(body);
}
