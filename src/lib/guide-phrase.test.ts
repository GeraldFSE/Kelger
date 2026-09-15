import { describe, expect, it, vi } from "vitest";

import type { AIProviderConfig } from "@/lib/ai-provider";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import type { GuideRequest } from "@/lib/guide";
import { guideReplyMode, phraseGuide } from "@/lib/guide-phrase";
import { GUIDE_SYSTEM_PROMPT, GUIDE_SYSTEM_PROMPT_TOOLS } from "@/lib/guide-prompt";

function node(id: string, label: string, kind: GraphNode["kind"]): GraphNode {
  return { id, label, kind, x: 0, y: 0, detail: "" };
}

const nodes = [node("inventory", "Inventory", "stock"), node("supplier", "Supplier", "cloud")];
const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", equation: "10" }];
const request: GuideRequest = { sessionId: "s", condition: "integrated_ai", trigger: "request", taskVersion: "inventory-v1", history: [], nodes, edges };

function config(over: Partial<AIProviderConfig> = {}): AIProviderConfig {
  return {
    selection: "openai",
    timeoutMs: 5000,
    openai: { apiKey: "o-key", baseUrl: "https://openai.test/v1", model: "gpt-test" },
    gemini: { apiKey: null, baseUrl: "https://gemini.test/v1beta", model: "gemini-test", thinkingLevel: null },
    ollama: { baseUrl: "http://127.0.0.1:1", model: "llama-test" },
    ...over,
  };
}

const geminiConfig = config({ selection: "gemini", gemini: { apiKey: "g-key", baseUrl: "https://gemini.test/v1beta", model: "gemini-test", thinkingLevel: null } });

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

function geminiParts(parts: unknown[]) {
  return json({ candidates: [{ finishReason: "STOP", content: { role: "model", parts } }] });
}

function sentBody(fetchImpl: ReturnType<typeof vi.fn>, call = 0) {
  return JSON.parse(String((fetchImpl.mock.calls[call] as unknown as [string, RequestInit])[1].body)) as Record<string, unknown>;
}

describe("guideReplyMode", () => {
  it("uses tools for Gemini and JSON for everything else", () => {
    expect(guideReplyMode(geminiConfig)).toBe("tools");
    expect(guideReplyMode(config())).toBe("json");
    expect(guideReplyMode(config({ selection: "ollama" }))).toBe("json");
  });
});

describe("phraseGuide in JSON mode", () => {
  it("parses the JSON reply and reports no tool use", async () => {
    const fetchImpl = vi.fn(async () => json({ choices: [{ message: { content: JSON.stringify({ message: "Look at Inventory.", highlightNodeIds: ["inventory"], highlightLinkIds: [] }) } }] }));
    const result = await phraseGuide(request, [], { config: config(), fetchImpl });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.reply).toEqual({ message: "Look at Inventory.", highlightNodeIds: ["inventory"], highlightLinkIds: [], highlightReason: null, mode: "json", viaTool: false, calls: 1 });
    expect(result.messages[0].content).toBe(GUIDE_SYSTEM_PROMPT);
    expect(sentBody(fetchImpl).tools).toBeUndefined();
  });
});

describe("phraseGuide in tool mode", () => {
  it("takes the message and highlights from a single tool call", async () => {
    const fetchImpl = vi.fn(async () => geminiParts([
      { functionCall: { name: "highlight_elements", args: { message: "Look at Inventory and Deliveries: stock only ever arrives. What should take it out?", nodeIds: ["inventory"], linkIds: ["deliveries"], reason: "nothing leaves the stock" } } },
    ]));
    const result = await phraseGuide(request, [], { config: geminiConfig, fetchImpl });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.reply).toEqual({
      message: "Look at Inventory and Deliveries: stock only ever arrives. What should take it out?",
      highlightNodeIds: ["inventory"],
      highlightLinkIds: ["deliveries"],
      highlightReason: "nothing leaves the stock",
      mode: "tools",
      viaTool: true,
      calls: 1,
    });
    expect(result.messages[0].content).toBe(GUIDE_SYSTEM_PROMPT_TOOLS);
    const body = sentBody(fetchImpl) as { tools: Array<{ functionDeclarations: Array<{ name: string }> }>; generationConfig: Record<string, unknown> };
    expect(body.tools[0].functionDeclarations[0].name).toBe("highlight_elements");
    expect(body.generationConfig.responseMimeType).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("accepts text beside the tool call when the message field is missing", async () => {
    const fetchImpl = vi.fn(async () => geminiParts([
      { functionCall: { name: "highlight_elements", args: { nodeIds: ["inventory"], linkIds: [], reason: "flat" } } },
      { text: "Inventory never changes." },
    ]));
    const result = await phraseGuide(request, [], { config: geminiConfig, fetchImpl });
    expect(result.ok && result.reply).toMatchObject({ message: "Inventory never changes.", highlightNodeIds: ["inventory"], viaTool: true, calls: 1 });
  });

  it("answers the tool once and asks for the text when the model only called the tool", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(geminiParts([{ functionCall: { name: "highlight_elements", args: { nodeIds: ["inventory", "ghost"], linkIds: [], reason: "flat" }, id: "call_9" }, thoughtSignature: "sig-9" }]))
      .mockResolvedValueOnce(geminiParts([{ text: "Inventory never changes; look at what should drain it." }]));
    const result = await phraseGuide(request, [], { config: geminiConfig, fetchImpl });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.reply.calls).toBe(2);
    expect(result.reply.message).toBe("Inventory never changes; look at what should drain it.");
    expect(result.reply.highlightNodeIds).toEqual(["inventory", "ghost"]);
    const second = sentBody(fetchImpl, 1) as { contents: Array<{ role: string; parts: unknown[] }> };
    // The replayed call carries Gemini's id and thought signature; without them Gemini 3.x answers HTTP 400.
    expect(second.contents.at(-2)).toEqual({ role: "model", parts: [{ functionCall: { name: "highlight_elements", args: { nodeIds: ["inventory", "ghost"], linkIds: [], reason: "flat" }, id: "call_9" }, thoughtSignature: "sig-9" }] });
    expect(second.contents.at(-1)).toEqual({ role: "user", parts: [{ functionResponse: { name: "highlight_elements", response: { applied: { nodeIds: ["inventory"], linkIds: [] }, ignoredUnknownIds: ["ghost"] }, id: "call_9" } }] });
  });

  it("still honours highlights when the model ignored the tool and answered in JSON", async () => {
    const fetchImpl = vi.fn(async () => geminiParts([{ text: JSON.stringify({ message: "Check Deliveries.", highlightNodeIds: [], highlightLinkIds: ["deliveries"] }) }]));
    const result = await phraseGuide(request, [], { config: geminiConfig, fetchImpl });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.reply).toMatchObject({ message: "Check Deliveries.", highlightLinkIds: ["deliveries"], viaTool: false, mode: "tools" });
  });

  it("reports a parse failure when a tool-only reply gets no text on the follow-up", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(geminiParts([{ functionCall: { name: "highlight_elements", args: { nodeIds: [], linkIds: [], reason: "" } } }]))
      .mockResolvedValueOnce(geminiParts([{ functionCall: { name: "highlight_elements", args: { nodeIds: [], linkIds: [], reason: "" } } }]));
    const result = await phraseGuide(request, [], { config: geminiConfig, fetchImpl });
    expect(result).toMatchObject({ ok: false, stage: "parse", detail: "the model highlighted elements but wrote no message" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
