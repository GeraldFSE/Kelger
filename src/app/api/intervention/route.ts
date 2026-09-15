import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@insforge/sdk/ssr";

import { phraseWithProvider } from "@/lib/ai-provider";
import { filterHighlightIds, normalizeGuideRequest, type GuideErrorResponse, type GuideRequest, type GuideResponse } from "@/lib/guide";
import { checkLeak } from "@/lib/guide-leak";
import { buildGuideMessages, GUIDE_RESPONSE_SCHEMA, GUIDE_SCHEMA_NAME, parseGuideReply } from "@/lib/guide-prompt";
import { diagnoseModel, MAX_DIAGNOSTICS, sortDiagnostics, type Diagnostic } from "@/lib/model-diagnostics";
import { diagnoseTask, taskLeakPatterns } from "@/lib/task-keys";
import { CONTEXT_BUDGET, prepareGuideContext } from "@/lib/assistant-context";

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
  let accessClient: ReturnType<typeof createServerClient> | null = null;
  let input: GuideRequest | null = null;
  try {
    input = normalizeGuideRequest(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid guide request" }, { status: 400 });
  }
  if (!input) return NextResponse.json({ error: "Invalid guide request" }, { status: 400 });
  if (input.condition !== "integrated_ai") return NextResponse.json({ error: "Integrated AI is not enabled for this condition" }, { status: 403 });

  if (process.env.NEXT_PUBLIC_INSFORGE_URL) {
    const client = createServerClient({ cookies: await cookies() });
    accessClient = client;
    const { data, error } = await client.database.rpc("studio_load_project", { project_id: input.sessionId });
    if (error || !data?.canEdit || data.condition !== "integrated_ai") return NextResponse.json({ error: "Integrated AI is not enabled for this project" }, { status: 403 });
    input.taskVersion = data.taskVersion;
    // Ground the assistant in the authoritative saved model, not forged client context.
    input.nodes = data.nodes;
    input.edges = data.edges;
    await client.database.rpc("studio_record_event", { event_id: crypto.randomUUID(), project_id: input.sessionId, kind: "guide_request" });
  }

  const diagnostics = collectDiagnostics(input);
  const prepared = prepareGuideContext(input, diagnostics);
  if (prepared.context.estimatedTokens > CONTEXT_BUDGET) return NextResponse.json({ error: "The model and recent messages exceed the assistant working budget. Shorten long model labels/equations or the question and try again.", code: "CONTEXT_TOO_LARGE" }, { status: 413 });
  input = prepared.request;
  // Uncached, fail-closed check immediately before dispatching to any provider.
  if (accessClient) {
    try {
      const { data, error } = await accessClient.database.rpc("studio_assistance_status");
      if (error || typeof data?.enabled !== "boolean") return NextResponse.json({ error: "Assistance availability could not be checked.", code: "ASSISTANCE_STATUS_UNAVAILABLE" }, { status: 503 });
      if (!data.enabled) return NextResponse.json({ error: "AI assistance has been paused by the administrator. Modelling and simulation are still available.", code: "ASSISTANCE_PAUSED" }, { status: 503 });
    } catch {
      return NextResponse.json({ error: "Assistance availability could not be checked.", code: "ASSISTANCE_STATUS_UNAVAILABLE" }, { status: 503 });
    }
  }
  const phrased = await phraseWithProvider({
    messages: buildGuideMessages(input, diagnostics),
    format: { type: "json", name: GUIDE_SCHEMA_NAME, schema: GUIDE_RESPONSE_SCHEMA },
    maxTokens: 260,
    contextTokens: CONTEXT_BUDGET,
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
    context: prepared.context,
  };
  return NextResponse.json(body);
}
