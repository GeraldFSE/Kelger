import { describe, expect, it, vi } from "vitest";

import { phraseWithProvider, readAIProviderConfig, resolveAIProvider, type AIProviderConfig } from "@/lib/ai-provider";

function config(overrides: Partial<AIProviderConfig> = {}): AIProviderConfig {
  return {
    selection: "auto",
    timeoutMs: 3000,
    openai: { apiKey: "test-key", baseUrl: "https://api.example.test/v1", model: "gpt-test" },
    gemini: { apiKey: null, baseUrl: "https://gemini.test/v1beta", model: "gemini-test", thinkingLevel: "minimal" },
    ollama: { baseUrl: "http://ollama.test", model: "llama-test" },
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const request = { messages: [{ role: "system" as const, content: "system prompt" }, { role: "user" as const, content: "{\"nodes\":[]}" }] };
const conversation = { messages: [{ role: "system" as const, content: "rules" }, { role: "user" as const, content: "first" }, { role: "assistant" as const, content: "reply" }, { role: "user" as const, content: "second" }] };

describe("readAIProviderConfig", () => {
  it("falls back to documented defaults and clamps the timeout", () => {
    const result = readAIProviderConfig({ AI_TIMEOUT_MS: "1" });
    expect(result.selection).toBe("auto");
    expect(result.timeoutMs).toBe(3000);
    expect(result.openai.apiKey).toBeNull();
    expect(result.openai.model).toBe("gpt-4o-mini");
    expect(result.ollama.model).toBe("llama3.2:latest");
    expect(result.gemini.apiKey).toBeNull();
    expect(result.gemini.model).toBe("gemini-3.6-flash");
    expect(result.gemini.thinkingLevel).toBe("minimal");
  });

  it("reads the Gemini key from GEMINI_API_KEY or GOOGLE_API_KEY", () => {
    expect(readAIProviderConfig({ GEMINI_API_KEY: " g " }).gemini.apiKey).toBe("g");
    expect(readAIProviderConfig({ GOOGLE_API_KEY: "goog" }).gemini.apiKey).toBe("goog");
    expect(readAIProviderConfig({ AI_PROVIDER: "gemini" }).selection).toBe("gemini");
    expect(readAIProviderConfig({ GEMINI_THINKING_LEVEL: "none" }).gemini.thinkingLevel).toBeNull();
    expect(readAIProviderConfig({ GEMINI_THINKING_LEVEL: "Low" }).gemini.thinkingLevel).toBe("low");
  });

  it("strips trailing slashes and honours an explicit selection", () => {
    const result = readAIProviderConfig({ AI_PROVIDER: "OpenAI", OPENAI_BASE_URL: "https://proxy.test/v1/", OPENAI_API_KEY: " k " });
    expect(result.selection).toBe("openai");
    expect(result.openai.baseUrl).toBe("https://proxy.test/v1");
    expect(result.openai.apiKey).toBe("k");
  });
});

describe("resolveAIProvider", () => {
  it("prefers OpenAI in auto mode when a key exists", () => {
    expect(resolveAIProvider(config())).toEqual({ provider: "openai", model: "gpt-test" });
  });

  it("falls back to Ollama in auto mode without a key", () => {
    expect(resolveAIProvider(config({ openai: { apiKey: null, baseUrl: "x", model: "gpt-test" } }))).toEqual({ provider: "ollama", model: "llama-test" });
  });

  it("refuses to silently switch when OpenAI is required but unconfigured", () => {
    expect(resolveAIProvider(config({ selection: "openai", openai: { apiKey: null, baseUrl: "x", model: "gpt-test" } }))).toBeNull();
    expect(resolveAIProvider(config({ selection: "gemini" }))).toBeNull();
  });

  it("uses Gemini in auto mode when only a Gemini key exists, and when pinned", () => {
    const gemini = { apiKey: "g", baseUrl: "https://gemini.test/v1beta", model: "gemini-test", thinkingLevel: "minimal" };
    expect(resolveAIProvider(config({ openai: { apiKey: null, baseUrl: "x", model: "gpt-test" }, gemini }))).toEqual({ provider: "gemini", model: "gemini-test" });
    expect(resolveAIProvider(config({ gemini }))).toEqual({ provider: "openai", model: "gpt-test" });
    expect(resolveAIProvider(config({ selection: "gemini", gemini }))).toEqual({ provider: "gemini", model: "gemini-test" });
  });
});

describe("phraseWithProvider", () => {
  it("sends a chat completion with the bearer key and returns the message text", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ choices: [{ message: { content: "\"Look at Inventory.\"" } }] }));
    const result = await phraseWithProvider({ ...request, format: { type: "json", name: "guide", schema: { type: "object" } } }, { config: config(), fetchImpl });

    expect(result).toEqual({ ok: true, text: "Look at Inventory.", toolCalls: [], provider: "openai", model: "gpt-test" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.example.test/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer test-key");
    const body = JSON.parse(String(init.body)) as { model: string; messages: Array<{ role: string }>; response_format: { type: string } };
    expect(body.model).toBe("gpt-test");
    expect(body.messages.map((message) => message.role)).toEqual(["system", "user"]);
    expect(body.response_format.type).toBe("json_schema");
  });

  it("forwards a multi-turn conversation unchanged to OpenAI", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ choices: [{ message: { content: "ok" } }] }));
    await phraseWithProvider(conversation, { config: config(), fetchImpl });
    const body = JSON.parse(String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { messages: unknown };
    expect(body.messages).toEqual(conversation.messages);
  });

  it("reports HTTP failures with the status and the provider's message instead of inventing text", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: "rate limited" }, 429));
    const result = await phraseWithProvider(request, { config: config(), fetchImpl });
    expect(result).toEqual({ ok: false, reason: "http_error", provider: "openai", model: "gpt-test", status: 429, detail: "rate limited" });
  });

  it("treats an OpenAI refusal or empty content as a failure", async () => {
    const refused = vi.fn(async () => jsonResponse({ choices: [{ message: { refusal: "no" } }] }));
    expect((await phraseWithProvider(request, { config: config(), fetchImpl: refused })).ok).toBe(false);
    const empty = vi.fn(async () => jsonResponse({ choices: [{ message: { content: "  " } }] }));
    expect(await phraseWithProvider(request, { config: config(), fetchImpl: empty })).toMatchObject({ ok: false, reason: "empty" });
  });

  it("maps an aborted request to a timeout and other throws to a network failure", async () => {
    const abort = vi.fn(async () => { throw Object.assign(new Error("aborted"), { name: "AbortError" }); });
    expect(await phraseWithProvider(request, { config: config(), fetchImpl: abort })).toMatchObject({ ok: false, reason: "timeout" });
    const offline = vi.fn(async () => { throw new Error("ECONNREFUSED"); });
    expect(await phraseWithProvider(request, { config: config(), fetchImpl: offline })).toMatchObject({ ok: false, reason: "network" });
  });

  it("uses Ollama's chat endpoint with the message array and a schema format when no key is set", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ message: { role: "assistant", content: "Check the delay." } }));
    const noKey = config({ openai: { apiKey: null, baseUrl: "x", model: "gpt-test" } });
    const result = await phraseWithProvider({ ...conversation, contextTokens: 16000, format: { type: "json", name: "guide", schema: { type: "object" } } }, { config: noKey, fetchImpl });

    expect(result).toEqual({ ok: true, text: "Check the delay.", toolCalls: [], provider: "ollama", model: "llama-test" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://ollama.test/api/chat");
    const body = JSON.parse(String(init.body)) as { format?: unknown; stream: boolean; messages: unknown; prompt?: unknown; options: { num_ctx: number } };
    expect(body.options.num_ctx).toBe(16000);
    expect(body.stream).toBe(false);
    expect(body.format).toEqual({ type: "object" });
    expect(body.messages).toEqual(conversation.messages);
    expect(body.prompt).toBeUndefined();
  });

  it("treats an Ollama reply without message content as empty", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ response: "legacy generate shape" }));
    const noKey = config({ openai: { apiKey: null, baseUrl: "x", model: "gpt-test" } });
    expect(await phraseWithProvider(request, { config: noKey, fetchImpl })).toMatchObject({ ok: false, reason: "empty", provider: "ollama" });
  });

  it("sends Gemini a system instruction, user/model contents, and a schema without additionalProperties", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ text: "{\"message\":\"Look at the loop.\"}" }] } }] }));
    const gemini = config({ selection: "gemini", gemini: { apiKey: "g-key", baseUrl: "https://gemini.test/v1beta", model: "gemini-test", thinkingLevel: "minimal" } });
    const schema = { type: "object", properties: { message: { type: "string" } }, required: ["message"], additionalProperties: false };
    const result = await phraseWithProvider({ ...conversation, format: { type: "json", name: "guide", schema }, maxTokens: 260 }, { config: gemini, fetchImpl });

    expect(result).toEqual({ ok: true, text: "{\"message\":\"Look at the loop.\"}", toolCalls: [], provider: "gemini", model: "gemini-test" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://gemini.test/v1beta/models/gemini-test:generateContent");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("g-key");
    expect(String(init.body)).not.toContain("g-key");
    const body = JSON.parse(String(init.body)) as { systemInstruction: unknown; contents: unknown; generationConfig: Record<string, unknown> };
    expect(body.systemInstruction).toEqual({ parts: [{ text: "rules" }] });
    expect(body.contents).toEqual([
      { role: "user", parts: [{ text: "first" }] },
      { role: "model", parts: [{ text: "reply" }] },
      { role: "user", parts: [{ text: "second" }] },
    ]);
    expect(body.generationConfig).toEqual({ temperature: 0.2, maxOutputTokens: 260, thinkingConfig: { thinkingLevel: "minimal" }, responseMimeType: "application/json", responseSchema: { type: "object", properties: { message: { type: "string" } }, required: ["message"] } });
  });

  it("sends Gemini function declarations and returns text plus parsed tool calls", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ candidates: [{ finishReason: "STOP", content: { role: "model", parts: [
      { functionCall: { name: "highlight_elements", args: { nodeIds: ["inventory"], linkIds: [], reason: "it never changes" } } },
      { text: "Look at Inventory: nothing drains it yet." },
    ] } }] }));
    const gemini = config({ selection: "gemini", gemini: { apiKey: "g-key", baseUrl: "https://gemini.test/v1beta", model: "gemini-test", thinkingLevel: null } });
    const tool = { name: "highlight_elements", description: "Point at elements.", parameters: { type: "object", properties: { nodeIds: { type: "array", items: { type: "string" } } }, required: ["nodeIds"], additionalProperties: false } };
    const result = await phraseWithProvider({ ...conversation, format: { type: "json", name: "guide", schema: {} }, tools: [tool] }, { config: gemini, fetchImpl });

    expect(result).toEqual({ ok: true, text: "Look at Inventory: nothing drains it yet.", toolCalls: [{ name: "highlight_elements", args: { nodeIds: ["inventory"], linkIds: [], reason: "it never changes" } }], provider: "gemini", model: "gemini-test" });
    const body = JSON.parse(String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { tools: unknown; generationConfig: Record<string, unknown> };
    expect(body.tools).toEqual([{ functionDeclarations: [{ name: "highlight_elements", description: "Point at elements.", parameters: { type: "object", properties: { nodeIds: { type: "array", items: { type: "string" } } }, required: ["nodeIds"] } }] }]);
    // Function calling and JSON response mode are mutually exclusive on Gemini; tools win.
    expect(body.generationConfig.responseMimeType).toBeUndefined();
  });

  it("replays assistant tool calls and tool results as Gemini function parts, and treats tool-only replies as ok", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ functionCall: { name: "highlight_elements", args: { nodeIds: ["a"] }, id: "call_1" }, thoughtSignature: "sig-1" }] } }] }));
    const gemini = config({ selection: "gemini", gemini: { apiKey: "g-key", baseUrl: "https://gemini.test/v1beta", model: "gemini-test", thinkingLevel: null } });
    const result = await phraseWithProvider({ messages: [
      { role: "system", content: "rules" },
      { role: "user", content: "q" },
      { role: "assistant", content: "", toolCalls: [{ name: "highlight_elements", args: { nodeIds: ["a"] }, id: "call_0", thoughtSignature: "sig-0" }] },
      { role: "tool", name: "highlight_elements", content: JSON.stringify({ applied: { nodeIds: ["a"] } }), callId: "call_0" },
    ] }, { config: gemini, fetchImpl });

    // The opaque id and thought signature come back on the parsed call so a replay can echo them.
    expect(result).toEqual({ ok: true, text: "", toolCalls: [{ name: "highlight_elements", args: { nodeIds: ["a"] }, id: "call_1", thoughtSignature: "sig-1" }], provider: "gemini", model: "gemini-test" });
    const body = JSON.parse(String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { contents: unknown };
    expect(body.contents).toEqual([
      { role: "user", parts: [{ text: "q" }] },
      { role: "model", parts: [{ functionCall: { name: "highlight_elements", args: { nodeIds: ["a"] }, id: "call_0" }, thoughtSignature: "sig-0" }] },
      { role: "user", parts: [{ functionResponse: { name: "highlight_elements", response: { applied: { nodeIds: ["a"] } }, id: "call_0" } }] },
    ]);
  });

  it("folds tool turns into plain text for providers without tool support", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ choices: [{ message: { content: "ok" } }] }));
    await phraseWithProvider({ messages: [
      { role: "user", content: "q" },
      { role: "assistant", content: "", toolCalls: [{ name: "highlight_elements", args: {} }] },
      { role: "tool", name: "highlight_elements", content: "{}" },
    ], tools: [{ name: "highlight_elements", description: "d", parameters: {} }] }, { config: config(), fetchImpl });
    const body = JSON.parse(String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { messages: unknown; tools?: unknown };
    expect(body.messages).toEqual([{ role: "user", content: "q" }, { role: "assistant", content: "" }, { role: "user", content: "Tool highlight_elements result: {}" }]);
    expect(body.tools).toBeUndefined();
  });

  it("maps Gemini safety blocks to refused and missing parts to empty", async () => {
    const gemini = config({ selection: "gemini", gemini: { apiKey: "g-key", baseUrl: "https://gemini.test/v1beta", model: "gemini-test", thinkingLevel: "minimal" } });
    const blocked = vi.fn(async () => jsonResponse({ candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] }));
    expect(await phraseWithProvider(request, { config: gemini, fetchImpl: blocked })).toMatchObject({ ok: false, reason: "refused", provider: "gemini" });
    const empty = vi.fn(async () => jsonResponse({ candidates: [{ finishReason: "STOP", content: { parts: [] } }] }));
    expect(await phraseWithProvider(request, { config: gemini, fetchImpl: empty })).toMatchObject({ ok: false, reason: "empty", provider: "gemini" });
    const http = vi.fn(async () => jsonResponse({ error: { message: "bad key" } }, 400));
    expect(await phraseWithProvider(request, { config: gemini, fetchImpl: http })).toEqual({ ok: false, reason: "http_error", provider: "gemini", model: "gemini-test", status: 400, detail: "bad key" });
  });

  it("returns no_provider without touching the network when nothing is configured", async () => {
    const fetchImpl = vi.fn();
    const result = await phraseWithProvider(request, { config: config({ selection: "openai", openai: { apiKey: null, baseUrl: "x", model: "gpt-test" } }), fetchImpl });
    expect(result).toEqual({ ok: false, reason: "no_provider", provider: null, model: null });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
