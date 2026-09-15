import { readAIProviderConfig, resolveAIProvider, type AIProviderConfig } from "@/lib/ai-provider";

/**
 * Environment plumbing for the eval runner. Vitest does not read
 * `.env.local`, so a real run loads it explicitly (shell variables win). The
 * judge can be pointed at a different provider/model than the guide under
 * test with JUDGE_PROVIDER / JUDGE_MODEL.
 */

export type EvalOptions = {
  dryRun: boolean;
  /** Dry-run reply mode: "json" (OpenAI-shaped fake) or "tools" (Gemini-shaped fake with the highlight tool). */
  dryRunMode: "json" | "tools";
  only: string | undefined;
  judge: boolean;
  temperature: number;
  latencyBudgetMs: number;
  /** Pause between scenarios so free-tier providers are not hammered. */
  pauseMs: number;
  /** How many times to retry a call that came back HTTP 429 (rate limited). */
  rateLimitRetries: number;
};

export function loadEvalEnv(options: { dryRun: boolean }) {
  if (options.dryRun) return;
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: rely on whatever the shell exported.
  }
}

function readNumber(raw: string | undefined, fallback: number) {
  const value = Number.parseFloat(raw ?? "");
  return Number.isFinite(value) ? value : fallback;
}

export function evalOptions(env: NodeJS.ProcessEnv = process.env): EvalOptions {
  return {
    dryRun: env.GUIDE_EVAL_DRY === "1",
    dryRunMode: env.GUIDE_EVAL_DRY_MODE === "tools" ? "tools" : "json",
    only: env.GUIDE_EVAL_ONLY?.trim() || undefined,
    judge: env.GUIDE_EVAL_NO_JUDGE !== "1",
    temperature: readNumber(env.GUIDE_EVAL_TEMPERATURE, 0),
    latencyBudgetMs: readNumber(env.GUIDE_EVAL_LATENCY_MS, 15_000),
    pauseMs: readNumber(env.GUIDE_EVAL_PAUSE_MS, 1000),
    rateLimitRetries: readNumber(env.GUIDE_EVAL_RETRIES, 3),
  };
}

export function guideConfig(env: NodeJS.ProcessEnv = process.env): AIProviderConfig {
  return readAIProviderConfig(env);
}

/** Same as the guide config unless JUDGE_PROVIDER / JUDGE_MODEL override the provider or its model name. */
export function judgeConfig(env: NodeJS.ProcessEnv = process.env): AIProviderConfig {
  const provider = env.JUDGE_PROVIDER?.trim();
  const model = env.JUDGE_MODEL?.trim();
  const overrides: NodeJS.ProcessEnv = { ...env };
  if (provider) overrides.AI_PROVIDER = provider;
  if (model) {
    const target = provider || resolveAIProvider(readAIProviderConfig(env))?.provider;
    if (target === "openai") overrides.OPENAI_MODEL = model;
    if (target === "gemini") overrides.GEMINI_MODEL = model;
    if (target === "ollama") overrides.OLLAMA_MODEL = model;
  }
  return readAIProviderConfig(overrides);
}

export function describeProvider(config: AIProviderConfig) {
  const resolved = resolveAIProvider(config);
  return resolved ? `${resolved.provider}/${resolved.model}` : "no provider configured";
}
