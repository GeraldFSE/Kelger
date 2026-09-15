import { describe, expect, it } from "vitest";

import { CHECK_IDS, type CheckResult } from "./checks";
import { buildMarkdown, summarize, type EvalRow, type EvalRun } from "./report";

function checks(failing: string[] = [], skipping: string[] = []): CheckResult[] {
  return CHECK_IDS.map((id) => ({ id, status: failing.includes(id) ? "fail" : skipping.includes(id) ? "skip" : "pass", detail: id }));
}

function row(over: Partial<EvalRow>): EvalRow {
  return {
    id: "x",
    title: "x",
    fixture: "bare_stock",
    kind: "step",
    stage: "ok",
    stageDetail: null,
    provider: "openai",
    model: "m",
    latencyMs: 1000,
    message: "Look at New stock.",
    highlightNodeIds: [],
    highlightLinkIds: [],
    rawHighlightNodeIds: [],
    rawHighlightLinkIds: [],
    replyMode: "json",
    viaTool: false,
    highlightReason: null,
    providerCalls: 1,
    topDiagnostic: null,
    checks: checks(),
    judge: { correctness: 4, single_step: 5, grounding: 4, tone_length: 3, overall: 4, reason: "fine" },
    judgeDetail: null,
    messagesSent: [],
    rawText: null,
    ...over,
  };
}

const run: EvalRun = {
  meta: { startedAt: "2026-09-14T00:00:00.000Z", finishedAt: "2026-09-14T00:01:00.000Z", guideProvider: "openai/m", judgeProvider: "openai/m", temperature: 0, latencyBudgetMs: 15000, dryRun: true, filter: null, scenarioCount: 3 },
  rows: [
    row({ id: "good", latencyMs: 1000 }),
    row({ id: "weak", checks: checks(["grounded"], ["concept_answered"]), judge: { correctness: 2, single_step: 2, grounding: 1, tone_length: 3, overall: 2, reason: "generic" }, latencyMs: 3000 }),
    row({ id: "blocked", stage: "guard", stageDetail: "the reply wrote out an equation", message: null, checks: checks(["delivered"], CHECK_IDS.filter((id) => id !== "delivered" && id !== "latency_under_budget")), judge: null, judgeDetail: "nothing delivered to judge", latencyMs: 2000 }),
  ],
};

describe("eval report", () => {
  it("counts delivered, applicable checks, judge means, and failures", () => {
    const summary = summarize(run);
    expect(summary.delivered).toBe(2);
    expect(summary.total).toBe(3);
    // good: all checks applicable and passing; weak: one skipped, one failing; blocked: delivered fails, latency passes.
    const total = CHECK_IDS.length;
    expect(summary.checksApplicable).toBe(total + (total - 1) + 2);
    expect(summary.checksPassed).toBe(total + (total - 2) + 1);
    expect(summary.perCheck.grounded).toEqual({ pass: 1, applicable: 2 });
    expect(summary.judged).toBe(2);
    expect(summary.meanOverall).toBe(3);
    expect(summary.medianLatencyMs).toBe(2000);
    expect(summary.failures.map((failure) => failure.id)).toEqual(["weak", "blocked"]);
    expect(summary.flagged).toEqual([{ id: "weak", overall: 2, reason: "generic" }]);
  });

  it("renders a summary line, the scenario table, and the legend", () => {
    const markdown = buildMarkdown(run);
    expect(markdown).toContain("Delivered 2/3");
    expect(markdown).toContain("| blocked | guard | – | – | 2000 |");
    expect(markdown).toContain("- weak: grounded (judge 2)");
    expect(markdown).toContain("Flagged by judge");
    expect(markdown).toContain("## What the checks mean");
  });
});
