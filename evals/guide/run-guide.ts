import type { AIProviderConfig, ChatMessage, ToolCall } from "@/lib/ai-provider";
import { CONTEXT_BUDGET, prepareGuideContext, type PreparedContext } from "@/lib/assistant-context";
import { filterHighlightIds, normalizeGuideRequest, type GuideFailureStage, type GuideRequest, type GuideSource } from "@/lib/guide";
import { checkLeak } from "@/lib/guide-leak";
import { guideReplyMode, phraseGuide, type GuidePhrasing } from "@/lib/guide-phrase";
import { buildGuideMessages, type GuideReply } from "@/lib/guide-prompt";
import { diagnoseModel, MAX_DIAGNOSTICS, sortDiagnostics, type Diagnostic } from "@/lib/model-diagnostics";
import { diagnoseTask, taskLeakPatterns } from "@/lib/task-keys";

import { getFixture } from "./fixtures";
import type { EvalScenario } from "./scenarios";

/**
 * Runs one scenario through the same steps as `POST` in
 * `src/app/api/intervention/route.ts`, in the same order, but keeps the
 * intermediate values the checks need: the diagnostics the prompt was built
 * from, the raw highlight IDs before invalid ones are dropped, the exact
 * messages sent, and the latency. `run-guide.test.ts` asserts that this stays
 * in step with the route.
 */

export type GuideRunResult = {
  stage: "ok" | GuideFailureStage | "budget";
  detail: string | null;
  request: GuideRequest;
  diagnostics: Diagnostic[];
  messages: ChatMessage[];
  rawText: string | null;
  rawReply: GuideReply | null;
  /** How the highlight arrived and the model's stated reason (tool mode only). */
  phrasing: Pick<GuidePhrasing, "mode" | "viaTool" | "highlightReason" | "calls"> | null;
  toolCalls: ToolCall[];
  message: string | null;
  highlightNodeIds: string[];
  highlightLinkIds: string[];
  provider: GuideSource | null;
  model: string | null;
  latencyMs: number;
  /** The route's context-window bookkeeping (estimated tokens, compaction), returned to the client as `context`. */
  context: PreparedContext;
};

export type RunGuideOptions = {
  config?: AIProviderConfig;
  fetchImpl?: typeof fetch;
  temperature?: number;
};

// Mirrors the route's private `collectDiagnostics`: the server recomputes generic and
// task-key findings and only trusts simulation-run errors from the client.
export function collectDiagnostics(input: GuideRequest): Diagnostic[] {
  const runErrors = (input.diagnostics ?? []).filter((diagnostic) => diagnostic.code === "simulation_error");
  return sortDiagnostics([...diagnoseModel(input.nodes, input.edges), ...diagnoseTask(input.taskVersion, input.nodes, input.edges), ...runErrors]).slice(0, MAX_DIAGNOSTICS);
}

/** The JSON body the Studio client would send for this scenario. */
export function scenarioRequestBody(scenario: EvalScenario) {
  const fixture = getFixture(scenario.fixture);
  return {
    sessionId: `eval-${scenario.id}`,
    condition: "integrated_ai",
    taskVersion: "inventory-v1",
    history: [],
    ...scenario.request,
    nodes: fixture.nodes,
    edges: fixture.edges,
  };
}

export async function runGuide(scenario: EvalScenario, options: RunGuideOptions = {}): Promise<GuideRunResult> {
  const normalized = normalizeGuideRequest(scenarioRequestBody(scenario));
  if (!normalized) throw new Error(`Scenario ${scenario.id} does not produce a valid guide request`);

  // Same order as the route: diagnostics, then context preparation (which may compact long histories), then the prompt.
  const diagnostics = collectDiagnostics(normalized);
  const prepared = prepareGuideContext(normalized, diagnostics);
  const request = prepared.request;
  const mode = options.config ? guideReplyMode(options.config) : "json";
  const messages = buildGuideMessages(request, diagnostics, mode);
  const base = { request, diagnostics, messages, context: prepared.context, rawText: null, rawReply: null, phrasing: null, toolCalls: [], message: null, highlightNodeIds: [], highlightLinkIds: [] };
  if (prepared.context.estimatedTokens > CONTEXT_BUDGET) {
    return { ...base, stage: "budget", detail: `estimated ${prepared.context.estimatedTokens} tokens exceeds the ${CONTEXT_BUDGET} budget`, provider: null, model: null, latencyMs: 0 };
  }

  const startedAt = performance.now();
  const phrased = await phraseGuide(request, diagnostics, { config: options.config, fetchImpl: options.fetchImpl, temperature: options.temperature, maxTokens: 260, contextTokens: CONTEXT_BUDGET });
  const latencyMs = Math.round(performance.now() - startedAt);

  if (!phrased.ok) {
    return { ...base, messages: phrased.messages, rawText: phrased.rawText, stage: phrased.stage, detail: `${phrased.detail}${phrased.status ? ` (HTTP ${phrased.status})` : ""}`, provider: phrased.provider, model: phrased.model, latencyMs };
  }
  const provider = { provider: phrased.provider, model: phrased.model, latencyMs, rawText: phrased.rawText, messages: phrased.messages, toolCalls: phrased.toolCalls };
  const rawReply: GuideReply = { message: phrased.reply.message, highlightNodeIds: phrased.reply.highlightNodeIds, highlightLinkIds: phrased.reply.highlightLinkIds };
  const phrasing = { mode: phrased.reply.mode, viaTool: phrased.reply.viaTool, highlightReason: phrased.reply.highlightReason, calls: phrased.reply.calls };

  const leak = checkLeak(rawReply.message, taskLeakPatterns(request.taskVersion, request.nodes));
  if (!leak.ok) return { ...base, ...provider, rawReply, phrasing, stage: "guard", detail: leak.detail };

  const highlights = filterHighlightIds([...rawReply.highlightNodeIds, ...rawReply.highlightLinkIds], request.nodes, request.edges);
  return { ...base, ...provider, rawReply, phrasing, stage: "ok", detail: null, message: rawReply.message, ...highlights };
}
