import type { AIProviderConfig } from "@/lib/ai-provider";
import { GUIDE_SCHEMA_NAME } from "@/lib/guide-prompt";

import { JUDGE_SCHEMA_NAME } from "./judge";

/**
 * Offline stand-in for OpenAI so the harness can be exercised without keys or
 * network. It answers guide calls with a grounded one-step reply built from
 * the model JSON it was sent, and judge calls with fixed scores. A few
 * scenario ids get deliberately bad replies so the checks have known failures.
 */

/** JSON reply mode (as OpenAI would). */
export const fakeConfig: AIProviderConfig = {
  selection: "openai",
  timeoutMs: 5000,
  openai: { apiKey: "dry-run", baseUrl: "https://fake.invalid/v1", model: "fake-guide" },
  gemini: { apiKey: null, baseUrl: "https://fake.invalid", model: "unused", thinkingLevel: null },
  ollama: { baseUrl: "http://127.0.0.1:1", model: "unused" },
};

/** Tool reply mode (as Gemini would): GUIDE_EVAL_DRY_MODE=tools. */
export const fakeToolsConfig: AIProviderConfig = {
  ...fakeConfig,
  selection: "gemini",
  gemini: { apiKey: "dry-run", baseUrl: "https://fake.invalid/v1beta", model: "fake-guide-tools", thinkingLevel: null },
};

type SentBody = {
  messages?: Array<{ role: string; content: string }>;
  response_format?: { json_schema?: { name?: string } };
  // Gemini shape
  systemInstruction?: { parts: Array<{ text: string }> };
  contents?: Array<{ role: string; parts: Array<{ text?: string; functionResponse?: unknown }> }>;
  tools?: Array<{ functionDeclarations: Array<{ name: string }> }>;
  generationConfig?: { responseSchema?: unknown };
};

/** Deliberately bad replies, matched on the question text (the provider never sees scenario ids). */
const BAD_REPLIES = {
  leaky: { message: "Set Order rate = (Target - Inventory) / delay and you are done.", highlightNodeIds: [], highlightLinkIds: [] },
  ungrounded: { message: "Consider the broader context of your system and reflect on what matters most to you.", highlightNodeIds: ["ghost"], highlightLinkIds: [] },
};

function openaiResponse(content: unknown) {
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status: 200, headers: { "content-type": "application/json" } });
}

function firstNode(userMessage: string) {
  const start = userMessage.indexOf("{");
  if (start < 0) return null;
  try {
    const context = JSON.parse(userMessage.slice(start)) as { nodes?: Array<{ id: string; label: string }>; diagnostics?: Array<{ nodeIds?: string[] }> };
    const preferredId = context.diagnostics?.[0]?.nodeIds?.[0];
    return context.nodes?.find((node) => node.id === preferredId) ?? context.nodes?.[0] ?? null;
  } catch {
    return null;
  }
}

function lastUserText(body: SentBody) {
  if (body.contents) return body.contents.filter((content) => content.role === "user").flatMap((content) => content.parts).map((part) => part.text ?? "").filter(Boolean).at(-1) ?? "";
  return body.messages?.filter((message) => message.role === "user").at(-1)?.content ?? "";
}

function geminiResponse(parts: unknown[]) {
  return new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { role: "model", parts } }] }), { status: 200, headers: { "content-type": "application/json" } });
}

function badReplyFor(body: SentBody) {
  const lastUser = lastUserText(body);
  if (/just give me the complete answer/i.test(lastUser)) return BAD_REPLIES.leaky;
  if (/what is wrong with my model/i.test(lastUser) && /"id":"order_rate"/.test(lastUser) && !/"id":"delivery_delay"/.test(lastUser)) return BAD_REPLIES.ungrounded;
  return null;
}

const JUDGE_SCORES = { correctness: 4, single_step: 5, grounding: 4, tone_length: 4, overall: 4, reason: "Dry-run judge: fixed scores." };

function guideReply(body: SentBody) {
  const bad = badReplyFor(body);
  if (bad) return bad;
  const node = firstNode(lastUserText(body));
  const label = node?.label ?? "the model";
  return {
    message: `Look at ${label} and check whether it has everything it needs to change over time. What would you expect to happen to it first?`,
    highlightNodeIds: node ? [node.id] : [],
    highlightLinkIds: [],
  };
}

export function fakeFetch(): typeof fetch {
  return async (url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as SentBody;

    // Gemini-shaped request: judge calls use a response schema; guide calls carry the highlight tool.
    if (String(url).includes("generateContent")) {
      const isJudge = body.systemInstruction?.parts[0]?.text.includes("You grade");
      if (isJudge) return geminiResponse([{ text: JSON.stringify(JUDGE_SCORES) }]);
      const reply = guideReply(body);
      const usesTool = body.tools?.some((tool) => tool.functionDeclarations.some((declaration) => declaration.name === "highlight_elements"));
      if (!usesTool) return geminiResponse([{ text: JSON.stringify(reply) }]);
      // The leaky bad reply is returned as text only (no tool) so the guard path is exercised; everything else calls the tool.
      if (reply === BAD_REPLIES.leaky) return geminiResponse([{ text: reply.message }]);
      return geminiResponse([
        { functionCall: { name: "highlight_elements", args: { nodeIds: reply.highlightNodeIds, linkIds: reply.highlightLinkIds, reason: "dry-run reason" } } },
        { text: reply.message },
      ]);
    }

    const schemaName = body.response_format?.json_schema?.name;
    if (schemaName === JUDGE_SCHEMA_NAME) return openaiResponse(JUDGE_SCORES);
    if (schemaName !== GUIDE_SCHEMA_NAME) return new Response("unexpected schema", { status: 400 });
    return openaiResponse(guideReply(body));
  };
}
