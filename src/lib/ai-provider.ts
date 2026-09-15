/**
 * Server-only chat providers for the integrated guide.
 *
 * All adapters take the same ordered message array (system, prior turns,
 * current user message) and optional JSON-schema output format. `auto` picks
 * OpenAI, then Gemini, whichever has a key, and otherwise the no-key local
 * Ollama fallback. Provider keys never leave this module or the server route.
 */

export type AIProviderName = "openai" | "gemini" | "ollama";
export type AIProviderSelection = AIProviderName | "auto";

export type AIProviderConfig = {
  selection: AIProviderSelection;
  timeoutMs: number;
  openai: { apiKey: string | null; baseUrl: string; model: string };
  gemini: { apiKey: string | null; baseUrl: string; model: string; thinkingLevel: string | null };
  ollama: { baseUrl: string; model: string };
};

export type ResolvedProvider = { provider: AIProviderName; model: string };

/** Either plain text or a strict JSON object described by a JSON schema. */
export type PhrasingFormat =
  | { type: "text" }
  | { type: "json"; name: string; schema: Record<string, unknown> };

export type ChatRole = "system" | "user" | "assistant" | "tool";

/** A tool the model may call. Only Gemini supports tools today; other adapters ignore them. */
export type ToolDefinition = { name: string; description: string; parameters: Record<string, unknown> };
/** `id` and `thoughtSignature` are opaque provider tokens that must be echoed back when the call is replayed (Gemini 3.x rejects a replay without its signature). */
export type ToolCall = { name: string; args: Record<string, unknown>; id?: string; thoughtSignature?: string };

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  /** An assistant turn; `toolCalls` replays a previous tool request when continuing after a tool result. */
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  /** The application's answer to one tool call, sent back so the model can finish its reply. */
  | { role: "tool"; name: string; content: string; /** The provider's id for the call being answered, when it gave one. */ callId?: string };

export type PhrasingRequest = {
  /** Ordered conversation: typically one system message, prior turns, then the current user message. */
  messages: ChatMessage[];
  format?: PhrasingFormat;
  temperature?: number;
  maxTokens?: number;
  /** Native local-provider context allocation for this request. */
  contextTokens?: number;
  /** Tools the model may call alongside (or instead of) its text. Ignored by adapters without tool support. */
  tools?: ToolDefinition[];
};

export type PhrasingFailure = "no_provider" | "http_error" | "timeout" | "network" | "empty" | "refused";

export type PhrasingResult =
  /** `text` may be empty when the model only called tools; callers decide whether to ask for the text in a follow-up. */
  | { ok: true; text: string; toolCalls: ToolCall[]; provider: AIProviderName; model: string }
  | { ok: false; reason: PhrasingFailure; provider: AIProviderName | null; model: string | null; status?: number; /** The provider's own error message, shortened, for server logs and evals. */ detail?: string };

/** Whether the resolved provider can accept `tools` on a request. */
export function providerSupportsTools(provider: AIProviderName) {
  return provider === "gemini";
}

export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_GEMINI_MODEL = "gemini-3.6-flash";
/** Gemini 3.x models think by default (~50 s per reply); "minimal" brings a guide reply to ~2 s. */
export const DEFAULT_GEMINI_THINKING_LEVEL = "minimal";
export const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
export const DEFAULT_OLLAMA_MODEL = "llama3.2:latest";
export const DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434";
const DEFAULT_TIMEOUT_MS = 20000;
const MIN_TIMEOUT_MS = 3000;
const MAX_TIMEOUT_MS = 60000;

type Env = Record<string, string | undefined>;

function clampTimeout(raw: string | undefined) {
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed)) return DEFAULT_TIMEOUT_MS;
  return Math.max(MIN_TIMEOUT_MS, Math.min(parsed, MAX_TIMEOUT_MS));
}

/** `GEMINI_THINKING_LEVEL=none` omits thinkingConfig (for models that reject it); anything else is passed through. */
function readThinkingLevel(raw: string | undefined) {
  const value = raw?.trim().toLowerCase();
  if (value === "none" || value === "off") return null;
  return value || DEFAULT_GEMINI_THINKING_LEVEL;
}

function trimSlash(url: string) {
  return url.replace(/\/+$/, "");
}

export function readAIProviderConfig(env: Env = process.env): AIProviderConfig {
  const rawSelection = env.AI_PROVIDER?.trim().toLowerCase();
  const selection: AIProviderSelection = rawSelection === "openai" || rawSelection === "gemini" || rawSelection === "ollama" ? rawSelection : "auto";
  return {
    selection,
    timeoutMs: clampTimeout(env.AI_TIMEOUT_MS ?? env.OLLAMA_TIMEOUT_MS),
    openai: {
      apiKey: env.OPENAI_API_KEY?.trim() || null,
      baseUrl: trimSlash(env.OPENAI_BASE_URL?.trim() || DEFAULT_OPENAI_BASE_URL),
      model: env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
    },
    gemini: {
      apiKey: env.GEMINI_API_KEY?.trim() || env.GOOGLE_API_KEY?.trim() || null,
      baseUrl: trimSlash(env.GEMINI_BASE_URL?.trim() || DEFAULT_GEMINI_BASE_URL),
      model: env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
      thinkingLevel: readThinkingLevel(env.GEMINI_THINKING_LEVEL),
    },
    ollama: {
      baseUrl: trimSlash(env.OLLAMA_BASE_URL?.trim() || DEFAULT_OLLAMA_BASE_URL),
      model: env.OLLAMA_MODEL?.trim() || DEFAULT_OLLAMA_MODEL,
    },
  };
}

/**
 * `auto` prefers OpenAI, then Gemini, whichever has a key, and otherwise falls
 * back to Ollama. An explicit keyed selection without a key resolves to
 * nothing so the route reports a neutral unavailable error instead of
 * quietly switching.
 */
export function resolveAIProvider(config: AIProviderConfig): ResolvedProvider | null {
  if (config.selection === "openai") {
    return config.openai.apiKey ? { provider: "openai", model: config.openai.model } : null;
  }
  if (config.selection === "gemini") {
    return config.gemini.apiKey ? { provider: "gemini", model: config.gemini.model } : null;
  }
  if (config.selection === "ollama") return { provider: "ollama", model: config.ollama.model };
  if (config.openai.apiKey) return { provider: "openai", model: config.openai.model };
  if (config.gemini.apiKey) return { provider: "gemini", model: config.gemini.model };
  return { provider: "ollama", model: config.ollama.model };
}

type FetchLike = typeof fetch;

async function postJson(url: string, body: unknown, headers: Record<string, string>, timeoutMs: number, fetchImpl: FetchLike) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return { kind: "response" as const, response };
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return { kind: aborted ? ("timeout" as const) : ("network" as const) };
  } finally {
    clearTimeout(timer);
  }
}

/** Pulls the provider's error message out of a non-2xx body so logs say why, never echoing keys. */
async function httpErrorDetail(response: Response) {
  try {
    const text = (await response.text()).slice(0, 2000);
    try {
      const parsed = JSON.parse(text) as { error?: { message?: unknown } | string; message?: unknown };
      const message = typeof parsed.error === "string" ? parsed.error : typeof parsed.error?.message === "string" ? parsed.error.message : typeof parsed.message === "string" ? parsed.message : null;
      if (message) return message.slice(0, 240);
    } catch {
      // Not JSON; fall through to the raw text.
    }
    return text.replace(/\s+/g, " ").trim().slice(0, 240) || undefined;
  } catch {
    return undefined;
  }
}

function cleanText(value: unknown) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/^['"]|['"]$/g, "");
}

async function phraseWithOpenAI(request: PhrasingRequest, config: AIProviderConfig, fetchImpl: FetchLike): Promise<PhrasingResult> {
  const { apiKey, baseUrl, model } = config.openai;
  if (!apiKey) return { ok: false, reason: "no_provider", provider: "openai", model };
  const format = request.format ?? { type: "text" };
  const body = {
    model,
    messages: toPlainMessages(request.messages),
    temperature: request.temperature ?? 0.2,
    max_tokens: request.maxTokens ?? 200,
    ...(format.type === "json"
      ? { response_format: { type: "json_schema", json_schema: { name: format.name, strict: true, schema: format.schema } } }
      : {}),
  };
  const outcome = await postJson(`${baseUrl}/chat/completions`, body, { authorization: `Bearer ${apiKey}` }, config.timeoutMs, fetchImpl);
  if (outcome.kind !== "response") return { ok: false, reason: outcome.kind, provider: "openai", model };
  if (!outcome.response.ok) return { ok: false, reason: "http_error", provider: "openai", model, status: outcome.response.status, detail: await httpErrorDetail(outcome.response) };

  let payload: { choices?: Array<{ message?: { content?: unknown; refusal?: unknown } }> };
  try {
    payload = await outcome.response.json() as typeof payload;
  } catch {
    return { ok: false, reason: "empty", provider: "openai", model };
  }
  const message = payload.choices?.[0]?.message;
  if (typeof message?.refusal === "string" && message.refusal.trim()) return { ok: false, reason: "refused", provider: "openai", model };
  const text = cleanText(message?.content);
  if (!text) return { ok: false, reason: "empty", provider: "openai", model };
  return { ok: true, text, toolCalls: [], provider: "openai", model };
}

/** Gemini's responseSchema is an OpenAPI subset: it rejects `additionalProperties`, so strip it recursively. */
function toGeminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (typeof schema !== "object" || schema === null) return schema;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === "additionalProperties") continue;
    out[key] = toGeminiSchema(value);
  }
  return out;
}

/** Adapters without tool support see plain text turns only; tool turns are folded into text so nothing is silently dropped. */
function toPlainMessages(messages: ChatMessage[]): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  return messages.map((message) => {
    if (message.role === "tool") return { role: "user" as const, content: `Tool ${message.name} result: ${message.content}` };
    if (message.role === "assistant") return { role: "assistant" as const, content: message.content };
    return { role: message.role, content: message.content };
  });
}

type GeminiPart = { text?: string; functionCall?: { name: string; args?: Record<string, unknown>; id?: string }; functionResponse?: { name: string; response: Record<string, unknown>; id?: string }; thoughtSignature?: string };

/** Gemini takes the system prompt separately, calls the assistant role `model`, and carries tool calls/results as parts. */
function toGeminiContents(messages: ChatMessage[]) {
  const system = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
  const contents = messages
    .filter((message) => message.role !== "system")
    .map((message) => {
      if (message.role === "tool") {
        let response: Record<string, unknown>;
        try {
          response = JSON.parse(message.content) as Record<string, unknown>;
        } catch {
          response = { result: message.content };
        }
        return { role: "user", parts: [{ functionResponse: { name: message.name, response, ...(message.callId ? { id: message.callId } : {}) } }] satisfies GeminiPart[] };
      }
      if (message.role === "assistant") {
        const parts: GeminiPart[] = [];
        if (message.content) parts.push({ text: message.content });
        for (const call of message.toolCalls ?? []) {
          parts.push({ functionCall: { name: call.name, args: call.args, ...(call.id ? { id: call.id } : {}) }, ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {}) });
        }
        return { role: "model", parts: parts.length ? parts : [{ text: "" }] };
      }
      return { role: "user", parts: [{ text: message.content }] satisfies GeminiPart[] };
    });
  return { system, contents };
}

async function phraseWithGemini(request: PhrasingRequest, config: AIProviderConfig, fetchImpl: FetchLike): Promise<PhrasingResult> {
  const { apiKey, baseUrl, model, thinkingLevel } = config.gemini;
  if (!apiKey) return { ok: false, reason: "no_provider", provider: "gemini", model };
  const format = request.format ?? { type: "text" };
  const { system, contents } = toGeminiContents(request.messages);
  const body = {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents,
    generationConfig: {
      temperature: request.temperature ?? 0.2,
      maxOutputTokens: request.maxTokens ?? 200,
      ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
      // Gemini cannot combine JSON response mode with function calling; tools win when both are supplied.
      ...(format.type === "json" && !request.tools?.length ? { responseMimeType: "application/json", responseSchema: toGeminiSchema(format.schema) } : {}),
    },
    ...(request.tools?.length
      ? { tools: [{ functionDeclarations: request.tools.map((tool) => ({ name: tool.name, description: tool.description, parameters: toGeminiSchema(tool.parameters) })) }] }
      : {}),
  };
  const outcome = await postJson(`${baseUrl}/models/${encodeURIComponent(model)}:generateContent`, body, { "x-goog-api-key": apiKey }, config.timeoutMs, fetchImpl);
  if (outcome.kind !== "response") return { ok: false, reason: outcome.kind, provider: "gemini", model };
  if (!outcome.response.ok) return { ok: false, reason: "http_error", provider: "gemini", model, status: outcome.response.status, detail: await httpErrorDetail(outcome.response) };

  let payload: { candidates?: Array<{ finishReason?: unknown; content?: { parts?: Array<{ text?: unknown; functionCall?: { name?: unknown; args?: unknown; id?: unknown }; thoughtSignature?: unknown }> } }>; promptFeedback?: { blockReason?: unknown } };
  try {
    payload = await outcome.response.json() as typeof payload;
  } catch {
    return { ok: false, reason: "empty", provider: "gemini", model };
  }
  const candidate = payload.candidates?.[0];
  if (payload.promptFeedback?.blockReason || candidate?.finishReason === "SAFETY" || candidate?.finishReason === "PROHIBITED_CONTENT") {
    return { ok: false, reason: "refused", provider: "gemini", model };
  }
  const parts = candidate?.content?.parts ?? [];
  const text = cleanText(parts.map((part) => (typeof part.text === "string" ? part.text : "")).join(""));
  const toolCalls: ToolCall[] = parts.flatMap((part) => {
    const call = part.functionCall;
    if (!call || typeof call.name !== "string") return [];
    const args = call.args && typeof call.args === "object" && !Array.isArray(call.args) ? call.args as Record<string, unknown> : {};
    return [{
      name: call.name,
      args,
      ...(typeof call.id === "string" ? { id: call.id } : {}),
      ...(typeof part.thoughtSignature === "string" ? { thoughtSignature: part.thoughtSignature } : {}),
    }];
  });
  if (!text && !toolCalls.length) return { ok: false, reason: "empty", provider: "gemini", model };
  return { ok: true, text, toolCalls, provider: "gemini", model };
}

async function phraseWithOllama(request: PhrasingRequest, config: AIProviderConfig, fetchImpl: FetchLike): Promise<PhrasingResult> {
  const { baseUrl, model } = config.ollama;
  const format = request.format ?? { type: "text" };
  const body = {
    model,
    messages: toPlainMessages(request.messages),
    stream: false,
    keep_alive: "30m",
    options: { temperature: request.temperature ?? 0.2, top_p: 0.8, num_predict: request.maxTokens ?? 200, ...(request.contextTokens ? { num_ctx: request.contextTokens } : {}) },
    ...(format.type === "json" ? { format: format.schema } : {}),
  };
  const outcome = await postJson(`${baseUrl}/api/chat`, body, {}, config.timeoutMs, fetchImpl);
  if (outcome.kind !== "response") return { ok: false, reason: outcome.kind, provider: "ollama", model };
  if (!outcome.response.ok) return { ok: false, reason: "http_error", provider: "ollama", model, status: outcome.response.status, detail: await httpErrorDetail(outcome.response) };

  let payload: { message?: { content?: unknown } };
  try {
    payload = await outcome.response.json() as typeof payload;
  } catch {
    return { ok: false, reason: "empty", provider: "ollama", model };
  }
  const text = cleanText(payload.message?.content);
  if (!text) return { ok: false, reason: "empty", provider: "ollama", model };
  return { ok: true, text, toolCalls: [], provider: "ollama", model };
}

/**
 * Send a chat conversation to the configured provider. Never call this from
 * client code: it reads the provider key from the environment.
 */
export async function phraseWithProvider(request: PhrasingRequest, options: { config?: AIProviderConfig; fetchImpl?: FetchLike } = {}): Promise<PhrasingResult> {
  if (typeof window !== "undefined") throw new Error("phraseWithProvider is server-only");
  const config = options.config ?? readAIProviderConfig();
  const fetchImpl = options.fetchImpl ?? fetch;
  const resolved = resolveAIProvider(config);
  if (!resolved) return { ok: false, reason: "no_provider", provider: null, model: null };
  if (resolved.provider === "openai") return phraseWithOpenAI(request, config, fetchImpl);
  if (resolved.provider === "gemini") return phraseWithGemini(request, config, fetchImpl);
  return phraseWithOllama(request, config, fetchImpl);
}
