/**
 * Server-only chat providers for the integrated guide.
 *
 * Both adapters take the same ordered message array (system, prior turns,
 * current user message) and optional JSON-schema output format. OpenAI is the
 * primary provider when a key is configured, and Ollama remains the no-key
 * local fallback. Provider keys never leave this module or the server route.
 */

export type AIProviderName = "openai" | "ollama";
export type AIProviderSelection = AIProviderName | "auto";

export type AIProviderConfig = {
  selection: AIProviderSelection;
  timeoutMs: number;
  openai: { apiKey: string | null; baseUrl: string; model: string };
  ollama: { baseUrl: string; model: string };
};

export type ResolvedProvider = { provider: AIProviderName; model: string };

/** Either plain text or a strict JSON object described by a JSON schema. */
export type PhrasingFormat =
  | { type: "text" }
  | { type: "json"; name: string; schema: Record<string, unknown> };

export type ChatRole = "system" | "user" | "assistant";
export type ChatMessage = { role: ChatRole; content: string };

export type PhrasingRequest = {
  /** Ordered conversation: typically one system message, prior turns, then the current user message. */
  messages: ChatMessage[];
  format?: PhrasingFormat;
  temperature?: number;
  maxTokens?: number;
};

export type PhrasingFailure = "no_provider" | "http_error" | "timeout" | "network" | "empty" | "refused";

export type PhrasingResult =
  | { ok: true; text: string; provider: AIProviderName; model: string }
  | { ok: false; reason: PhrasingFailure; provider: AIProviderName | null; model: string | null; status?: number };

export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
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

function trimSlash(url: string) {
  return url.replace(/\/+$/, "");
}

export function readAIProviderConfig(env: Env = process.env): AIProviderConfig {
  const rawSelection = env.AI_PROVIDER?.trim().toLowerCase();
  const selection: AIProviderSelection = rawSelection === "openai" || rawSelection === "ollama" ? rawSelection : "auto";
  return {
    selection,
    timeoutMs: clampTimeout(env.AI_TIMEOUT_MS ?? env.OLLAMA_TIMEOUT_MS),
    openai: {
      apiKey: env.OPENAI_API_KEY?.trim() || null,
      baseUrl: trimSlash(env.OPENAI_BASE_URL?.trim() || DEFAULT_OPENAI_BASE_URL),
      model: env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
    },
    ollama: {
      baseUrl: trimSlash(env.OLLAMA_BASE_URL?.trim() || DEFAULT_OLLAMA_BASE_URL),
      model: env.OLLAMA_MODEL?.trim() || DEFAULT_OLLAMA_MODEL,
    },
  };
}

/**
 * `auto` prefers OpenAI when a key exists and otherwise falls back to Ollama.
 * An explicit `openai` selection without a key resolves to nothing so the
 * route reports a neutral unavailable error instead of quietly switching.
 */
export function resolveAIProvider(config: AIProviderConfig): ResolvedProvider | null {
  if (config.selection === "openai") {
    return config.openai.apiKey ? { provider: "openai", model: config.openai.model } : null;
  }
  if (config.selection === "ollama") return { provider: "ollama", model: config.ollama.model };
  if (config.openai.apiKey) return { provider: "openai", model: config.openai.model };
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
    messages: request.messages,
    temperature: request.temperature ?? 0.2,
    max_tokens: request.maxTokens ?? 200,
    ...(format.type === "json"
      ? { response_format: { type: "json_schema", json_schema: { name: format.name, strict: true, schema: format.schema } } }
      : {}),
  };
  const outcome = await postJson(`${baseUrl}/chat/completions`, body, { authorization: `Bearer ${apiKey}` }, config.timeoutMs, fetchImpl);
  if (outcome.kind !== "response") return { ok: false, reason: outcome.kind, provider: "openai", model };
  if (!outcome.response.ok) return { ok: false, reason: "http_error", provider: "openai", model, status: outcome.response.status };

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
  return { ok: true, text, provider: "openai", model };
}

async function phraseWithOllama(request: PhrasingRequest, config: AIProviderConfig, fetchImpl: FetchLike): Promise<PhrasingResult> {
  const { baseUrl, model } = config.ollama;
  const format = request.format ?? { type: "text" };
  const body = {
    model,
    messages: request.messages,
    stream: false,
    keep_alive: "30m",
    options: { temperature: request.temperature ?? 0.2, top_p: 0.8, num_predict: request.maxTokens ?? 200 },
    ...(format.type === "json" ? { format: format.schema } : {}),
  };
  const outcome = await postJson(`${baseUrl}/api/chat`, body, {}, config.timeoutMs, fetchImpl);
  if (outcome.kind !== "response") return { ok: false, reason: outcome.kind, provider: "ollama", model };
  if (!outcome.response.ok) return { ok: false, reason: "http_error", provider: "ollama", model, status: outcome.response.status };

  let payload: { message?: { content?: unknown } };
  try {
    payload = await outcome.response.json() as typeof payload;
  } catch {
    return { ok: false, reason: "empty", provider: "ollama", model };
  }
  const text = cleanText(payload.message?.content);
  if (!text) return { ok: false, reason: "empty", provider: "ollama", model };
  return { ok: true, text, provider: "ollama", model };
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
  return resolved.provider === "openai"
    ? phraseWithOpenAI(request, config, fetchImpl)
    : phraseWithOllama(request, config, fetchImpl);
}
