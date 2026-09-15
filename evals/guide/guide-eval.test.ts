import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { checkContext, runChecks } from "./checks";
import { describeProvider, evalOptions, guideConfig, judgeConfig, loadEvalEnv } from "./env";
import { fakeConfig, fakeFetch, fakeToolsConfig } from "./fake-provider";
import { judgeReply } from "./judge";
import { buildMarkdown, summarize, writeReport, type EvalRow, type EvalRun } from "./report";
import { runGuide } from "./run-guide";
import { selectScenarios } from "./scenarios";

/**
 * The eval runner. Gated by GUIDE_EVAL=1 so `pnpm test` skips it; `pnpm eval`
 * and `pnpm eval:dry` set the flag. One Vitest test per scenario keeps the
 * terminal progress readable; a weak reply is a report row, not a failed
 * test — the tests only fail when the harness itself breaks.
 */

const RESULTS_DIR = fileURLToPath(new URL("../results/", import.meta.url));
const enabled = process.env.GUIDE_EVAL === "1";
const options = evalOptions();
const scenarios = selectScenarios(options.only);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Free tiers answer HTTP 429 after a burst; wait and retry a few times before recording it as a failure. */
async function withRateLimitRetry<T>(label: string, call: () => Promise<T>, isRateLimited: (value: T) => boolean) {
  let value = await call();
  for (let attempt = 1; attempt <= options.rateLimitRetries && isRateLimited(value); attempt += 1) {
    const waitMs = 15_000 * attempt;
    console.log(`[eval] ${label}: rate limited (HTTP 429); waiting ${waitMs / 1000}s before retry ${attempt}/${options.rateLimitRetries}`);
    await sleep(waitMs);
    value = await call();
  }
  return value;
}

const rateLimited = (detail: string | null | undefined) => /HTTP 429/.test(detail ?? "");

describe.skipIf(!enabled)("guide prompt evaluation", () => {
  const rows: EvalRow[] = [];
  const startedAt = new Date().toISOString();
  let providerOptions: { config?: ReturnType<typeof guideConfig>; fetchImpl?: typeof fetch } = {};
  let judgeOptions: { config?: ReturnType<typeof judgeConfig>; fetchImpl?: typeof fetch } = {};
  let guideLabel = "";
  let judgeLabel: string | null = null;

  beforeAll(() => {
    loadEvalEnv({ dryRun: options.dryRun });
    if (options.dryRun) {
      providerOptions = { config: options.dryRunMode === "tools" ? fakeToolsConfig : fakeConfig, fetchImpl: fakeFetch() };
      judgeOptions = providerOptions;
    } else {
      providerOptions = { config: guideConfig() };
      judgeOptions = { config: judgeConfig() };
    }
    guideLabel = describeProvider(providerOptions.config!);
    judgeLabel = options.judge ? describeProvider(judgeOptions.config!) : null;
    console.log(`[eval] guide ${guideLabel} · judge ${judgeLabel ?? "off"} · ${scenarios.length} scenarios · temperature ${options.temperature}${options.dryRun ? " · DRY RUN" : ""}`);
  });

  it.each(scenarios)("$id — $title", async (scenario) => {
    if (!options.dryRun && rows.length && options.pauseMs > 0) await sleep(options.pauseMs);
    const result = await withRateLimitRetry(scenario.id, () => runGuide(scenario, { ...providerOptions, temperature: options.temperature }), (value) => value.stage === "provider" && rateLimited(value.detail));
    const checks = runChecks(checkContext(scenario, result, options.latencyBudgetMs));
    const judged = options.judge
      ? await withRateLimitRetry(`${scenario.id} judge`, () => judgeReply(scenario, result, judgeOptions), (value) => !value.ok && rateLimited(value.detail))
      : null;

    rows.push({
      id: scenario.id,
      title: scenario.title,
      fixture: scenario.fixture,
      kind: scenario.expect.kind,
      stage: result.stage,
      stageDetail: result.detail,
      provider: result.provider,
      model: result.model,
      latencyMs: result.latencyMs,
      message: result.message,
      highlightNodeIds: result.highlightNodeIds,
      highlightLinkIds: result.highlightLinkIds,
      rawHighlightNodeIds: result.rawReply?.highlightNodeIds ?? [],
      rawHighlightLinkIds: result.rawReply?.highlightLinkIds ?? [],
      replyMode: result.phrasing?.mode ?? null,
      viaTool: result.phrasing?.viaTool ?? false,
      highlightReason: result.phrasing?.highlightReason ?? null,
      providerCalls: result.phrasing?.calls ?? 1,
      topDiagnostic: result.diagnostics[0] ?? null,
      checks,
      judge: judged?.ok ? judged.scores : null,
      judgeDetail: judged && !judged.ok ? judged.detail : null,
      messagesSent: result.messages,
      rawText: result.rawText,
    });

    const passed = checks.filter((check) => check.status === "pass").length;
    const applicable = checks.filter((check) => check.status !== "skip").length;
    console.log(`[eval] ${scenario.id}: ${result.stage === "ok" ? "delivered" : `NOT delivered (${result.stage})`} · checks ${passed}/${applicable}${judged?.ok ? ` · judge ${judged.scores.overall}` : ""} · ${result.latencyMs} ms`);

    // The harness must always produce a well-formed row; quality lives in the report.
    expect(checks.length).toBeGreaterThan(0);
  }, 300_000);

  afterAll(() => {
    if (!rows.length) return;
    const run: EvalRun = {
      meta: {
        startedAt,
        finishedAt: new Date().toISOString(),
        guideProvider: guideLabel,
        judgeProvider: judgeLabel,
        temperature: options.temperature,
        latencyBudgetMs: options.latencyBudgetMs,
        dryRun: options.dryRun,
        filter: options.only ?? null,
        scenarioCount: rows.length,
      },
      rows,
    };
    const { markdownPath, latestPath } = writeReport(run, RESULTS_DIR);
    const summary = summarize(run);
    console.log(buildMarkdown(run).split("\n## Scenarios")[0]);
    console.log(`[eval] report: ${latestPath} (copy: ${markdownPath}) · ${summary.failures.length} scenario${summary.failures.length === 1 ? "" : "s"} with failures`);
  }, 30_000);
});
