import { phraseWithProvider, providerSupportsTools, readAIProviderConfig, resolveAIProvider, type AIProviderConfig, type ChatMessage, type ToolCall } from "@/lib/ai-provider";
import type { GuideRequest, GuideSource } from "@/lib/guide";
import { buildGuideMessages, GUIDE_RESPONSE_SCHEMA, GUIDE_SCHEMA_NAME, parseGuideReply, parseGuideText, type GuideReplyMode } from "@/lib/guide-prompt";
import { extractHighlightRequest, HIGHLIGHT_TOOL, HIGHLIGHT_TOOL_NAME, highlightToolResult } from "@/lib/guide-tools";
import type { Diagnostic } from "@/lib/model-diagnostics";

export const GUIDE_TEMPERATURE = 0.3;

/**
 * SERVER-ONLY. One call that turns a validated guide request into a raw
 * reply, choosing the reply mode by provider: providers with tool support get
 * the highlight tool and answer in plain text; the rest answer in JSON. The
 * route and the eval runner both use this so they cannot drift apart.
 */

export type GuidePhrasing = {
  message: string;
  /** Raw ids as the model gave them; the caller filters them against the model. */
  highlightNodeIds: string[];
  highlightLinkIds: string[];
  /** The model's own reason for the highlight (tool mode only). */
  highlightReason: string | null;
  mode: GuideReplyMode;
  /** True when the highlight came from a tool call rather than JSON fields. */
  viaTool: boolean;
  /** Number of provider calls made (2 when the model called the tool without writing text). */
  calls: number;
};

export type PhraseGuideResult =
  | { ok: true; reply: GuidePhrasing; provider: GuideSource; model: string; messages: ChatMessage[]; rawText: string; toolCalls: ToolCall[] }
  | { ok: false; stage: "provider" | "parse"; detail: string; provider: GuideSource | null; model: string | null; messages: ChatMessage[]; rawText: string | null; status?: number };

function providerFailureDetail(phrased: { reason: string; detail?: string }) {
  return phrased.detail ? `${phrased.reason}: ${phrased.detail}` : phrased.reason;
}

export type PhraseGuideOptions = {
  config?: AIProviderConfig;
  fetchImpl?: typeof fetch;
  temperature?: number;
  maxTokens?: number;
  contextTokens?: number;
};

export function guideReplyMode(config: AIProviderConfig): GuideReplyMode {
  const resolved = resolveAIProvider(config);
  return resolved && providerSupportsTools(resolved.provider) ? "tools" : "json";
}

export async function phraseGuide(request: GuideRequest, diagnostics: Diagnostic[], options: PhraseGuideOptions = {}): Promise<PhraseGuideResult> {
  const config = options.config ?? readAIProviderConfig();
  const mode = guideReplyMode(config);
  const messages = buildGuideMessages(request, diagnostics, mode);
  const common = { temperature: options.temperature, maxTokens: options.maxTokens ?? 260, contextTokens: options.contextTokens };
  const providerOptions = { config, fetchImpl: options.fetchImpl };

  if (mode === "json") {
    const phrased = await phraseWithProvider({ messages, format: { type: "json", name: GUIDE_SCHEMA_NAME, schema: GUIDE_RESPONSE_SCHEMA }, ...common }, providerOptions);
    if (!phrased.ok) return { ok: false, stage: "provider", detail: providerFailureDetail(phrased), provider: phrased.provider, model: phrased.model, messages, rawText: null, status: phrased.status };
    const parsed = parseGuideReply(phrased.text);
    if (!parsed) return { ok: false, stage: "parse", detail: "the reply was not valid JSON with a message field", provider: phrased.provider, model: phrased.model, messages, rawText: phrased.text };
    return {
      ok: true,
      reply: { message: parsed.message, highlightNodeIds: parsed.highlightNodeIds, highlightLinkIds: parsed.highlightLinkIds, highlightReason: null, mode, viaTool: false, calls: 1 },
      provider: phrased.provider,
      model: phrased.model,
      messages,
      rawText: phrased.text,
      toolCalls: [],
    };
  }

  // Tool mode: message as text, highlight via the tool, ideally in one reply.
  const first = await phraseWithProvider({ messages, tools: [HIGHLIGHT_TOOL], ...common }, providerOptions);
  if (!first.ok) return { ok: false, stage: "provider", detail: providerFailureDetail(first), provider: first.provider, model: first.model, messages, rawText: null, status: first.status };
  const highlight = extractHighlightRequest(first.toolCalls);
  // The message normally arrives inside the tool call; text outside it is a fallback.
  let text = highlight?.message || first.text;
  let calls = 1;
  let rawText = first.text || highlight?.message || "";
  let sentMessages = messages;

  // The model called the tool without a message: answer the tool once and ask it to finish. Bounded to one extra call.
  if (!text.trim() && highlight) {
    const result = highlightToolResult(highlight, request.nodes, request.edges);
    sentMessages = [
      ...messages,
      { role: "assistant", content: "", toolCalls: first.toolCalls },
      { role: "tool", name: HIGHLIGHT_TOOL_NAME, content: JSON.stringify(result), callId: first.toolCalls.find((call) => call.name === HIGHLIGHT_TOOL_NAME)?.id },
    ];
    const second = await phraseWithProvider({ messages: sentMessages, tools: [HIGHLIGHT_TOOL], ...common }, providerOptions);
    calls = 2;
    if (!second.ok) return { ok: false, stage: "provider", detail: providerFailureDetail(second), provider: second.provider, model: second.model, messages: sentMessages, rawText: null, status: second.status };
    text = second.text;
    rawText = second.text;
  }

  const message = parseGuideText(text);
  if (!message) return { ok: false, stage: "parse", detail: highlight ? "the model highlighted elements but wrote no message" : "the reply was empty", provider: first.provider, model: first.model, messages: sentMessages, rawText };

  // A model that ignored the tool and answered in JSON anyway still gets its highlights honoured.
  const jsonFallback = !highlight && text.trim().startsWith("{") ? parseGuideReply(text) : null;
  return {
    ok: true,
    reply: {
      message,
      highlightNodeIds: highlight?.nodeIds ?? jsonFallback?.highlightNodeIds ?? [],
      highlightLinkIds: highlight?.linkIds ?? jsonFallback?.highlightLinkIds ?? [],
      highlightReason: highlight?.reason || null,
      mode,
      viaTool: Boolean(highlight),
      calls,
    },
    provider: first.provider,
    model: first.model,
    messages: sentMessages,
    rawText,
    toolCalls: first.toolCalls,
  };
}
