import { describe, expect, it, vi } from "vitest";

import { phraseWithProvider, readAIProviderConfig, resolveAIProvider, type AIProviderConfig } from "@/lib/ai-provider";

function config(overrides: Partial<AIProviderConfig> = {}): AIProviderConfig {
  return {
    selection: "auto",
    timeoutMs: 3000,
    openai: { apiKey: "test-key", baseUrl: "https://api.example.test/v1", model: "gpt-test" },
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
  });
});

describe("phraseWithProvider", () => {
  it("sends a chat completion with the bearer key and returns the message text", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ choices: [{ message: { content: "\"Look at Inventory.\"" } }] }));
    const result = await phraseWithProvider({ ...request, format: { type: "json", name: "guide", schema: { type: "object" } } }, { config: config(), fetchImpl });

    expect(result).toEqual({ ok: true, text: "Look at Inventory.", provider: "openai", model: "gpt-test" });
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

  it("reports HTTP failures with the status instead of inventing text", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: "rate limited" }, 429));
    const result = await phraseWithProvider(request, { config: config(), fetchImpl });
    expect(result).toEqual({ ok: false, reason: "http_error", provider: "openai", model: "gpt-test", status: 429 });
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
    const result = await phraseWithProvider({ ...conversation, format: { type: "json", name: "guide", schema: { type: "object" } } }, { config: noKey, fetchImpl });

    expect(result).toEqual({ ok: true, text: "Check the delay.", provider: "ollama", model: "llama-test" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://ollama.test/api/chat");
    const body = JSON.parse(String(init.body)) as { format?: unknown; stream: boolean; messages: unknown; prompt?: unknown };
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

  it("returns no_provider without touching the network when nothing is configured", async () => {
    const fetchImpl = vi.fn();
    const result = await phraseWithProvider(request, { config: config({ selection: "openai", openai: { apiKey: null, baseUrl: "x", model: "gpt-test" } }), fetchImpl });
    expect(result).toEqual({ ok: false, reason: "no_provider", provider: null, model: null });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
