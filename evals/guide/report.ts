import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { ChatMessage } from "@/lib/ai-provider";
import type { Diagnostic } from "@/lib/model-diagnostics";

import { CHECK_IDS, CHECK_MEANINGS, type CheckId, type CheckResult } from "./checks";
import { JUDGE_CRITERIA, type JudgeScores } from "./judge";

/**
 * Report model and writers. `buildMarkdown` is pure so its counts can be
 * unit-tested; `writeReport` puts a timestamped Markdown + JSON pair in the
 * results directory and refreshes `latest.*`.
 */

export type EvalRow = {
  id: string;
  title: string;
  fixture: string;
  kind: string;
  stage: string;
  stageDetail: string | null;
  provider: string | null;
  model: string | null;
  latencyMs: number;
  message: string | null;
  highlightNodeIds: string[];
  highlightLinkIds: string[];
  rawHighlightNodeIds: string[];
  rawHighlightLinkIds: string[];
  replyMode: "json" | "tools" | null;
  viaTool: boolean;
  highlightReason: string | null;
  providerCalls: number;
  topDiagnostic: Diagnostic | null;
  checks: CheckResult[];
  judge: JudgeScores | null;
  judgeDetail: string | null;
  messagesSent: ChatMessage[];
  rawText: string | null;
};

export type EvalRun = {
  meta: {
    startedAt: string;
    finishedAt: string;
    guideProvider: string;
    judgeProvider: string | null;
    temperature: number;
    latencyBudgetMs: number;
    dryRun: boolean;
    filter: string | null;
    scenarioCount: number;
  };
  rows: EvalRow[];
};

export type EvalSummary = {
  delivered: number;
  total: number;
  checksPassed: number;
  checksApplicable: number;
  perCheck: Record<CheckId, { pass: number; applicable: number }>;
  judged: number;
  meanOverall: number | null;
  meanByCriterion: Record<(typeof JUDGE_CRITERIA)[number], number | null>;
  medianLatencyMs: number;
  failures: Array<{ id: string; reason: string }>;
  flagged: Array<{ id: string; overall: number; reason: string }>;
};

function mean(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function summarize(run: EvalRun): EvalSummary {
  const perCheck = Object.fromEntries(CHECK_IDS.map((id) => [id, { pass: 0, applicable: 0 }])) as EvalSummary["perCheck"];
  let checksPassed = 0;
  let checksApplicable = 0;
  const failures: EvalSummary["failures"] = [];
  const flagged: EvalSummary["flagged"] = [];

  for (const row of run.rows) {
    const failed = row.checks.filter((check) => check.status === "fail").map((check) => check.id);
    for (const check of row.checks) {
      if (check.status === "skip") continue;
      perCheck[check.id].applicable += 1;
      checksApplicable += 1;
      if (check.status === "pass") {
        perCheck[check.id].pass += 1;
        checksPassed += 1;
      }
    }
    if (row.stage !== "ok") failures.push({ id: row.id, reason: `NOT DELIVERED (${row.stage}: ${row.stageDetail ?? "unknown"})` });
    else if (failed.length) failures.push({ id: row.id, reason: failed.join(", ") + (row.judge ? ` (judge ${row.judge.overall})` : "") });
    if (row.judge && row.judge.overall <= 2) flagged.push({ id: row.id, overall: row.judge.overall, reason: row.judge.reason });
  }

  const judged = run.rows.filter((row) => row.judge);
  return {
    delivered: run.rows.filter((row) => row.stage === "ok").length,
    total: run.rows.length,
    checksPassed,
    checksApplicable,
    perCheck,
    judged: judged.length,
    meanOverall: mean(judged.map((row) => row.judge!.overall)),
    meanByCriterion: Object.fromEntries(JUDGE_CRITERIA.map((criterion) => [criterion, mean(judged.map((row) => row.judge![criterion]))])) as EvalSummary["meanByCriterion"],
    medianLatencyMs: median(run.rows.map((row) => row.latencyMs)),
    failures,
    flagged,
  };
}

function fmt(value: number | null, digits = 1) {
  return value === null ? "–" : value.toFixed(digits);
}

function cell(text: string | null | undefined, max = 110) {
  const flat = (text ?? "").replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export function buildMarkdown(run: EvalRun): string {
  const summary = summarize(run);
  const lines: string[] = [];
  lines.push(`# Guide eval  ${run.meta.finishedAt}`);
  lines.push("");
  lines.push(`Guide: ${run.meta.guideProvider}  temp ${run.meta.temperature} · Judge: ${run.meta.judgeProvider ?? "off"} · Scenarios: ${run.meta.scenarioCount}${run.meta.filter ? ` (filter "${run.meta.filter}")` : ""} · Dry run: ${run.meta.dryRun ? "yes" : "no"}`);
  lines.push("");
  lines.push("## Summary");
  lines.push("");
  const rate = summary.checksApplicable ? Math.round((summary.checksPassed / summary.checksApplicable) * 100) : 0;
  const criteria = JUDGE_CRITERIA.map((criterion) => `${criterion} ${fmt(summary.meanByCriterion[criterion])}`).join(", ");
  const toolRows = run.rows.filter((row) => row.replyMode === "tools");
  if (toolRows.length) lines.push(`Highlight tool: ${toolRows.filter((row) => row.viaTool).length}/${toolRows.length} replies called it · ${toolRows.filter((row) => row.providerCalls > 1).length} needed a follow-up call`);
  if (toolRows.length) lines.push("");
  lines.push(`Delivered ${summary.delivered}/${summary.total} · checks passed ${rate}% (${summary.checksPassed}/${summary.checksApplicable} applicable) · mean judge overall ${fmt(summary.meanOverall)}${summary.judged ? ` over ${summary.judged} judged (${criteria})` : ""} · median latency ${(summary.medianLatencyMs / 1000).toFixed(1)} s`);
  lines.push("");
  lines.push(`Per-check: ${CHECK_IDS.map((id) => `${id} ${summary.perCheck[id].pass}/${summary.perCheck[id].applicable}`).join(" · ")}`);
  lines.push("");
  lines.push(summary.failures.length ? "Failures:" : "Failures: none");
  for (const failure of summary.failures) lines.push(`- ${failure.id}: ${failure.reason}`);
  if (summary.flagged.length) {
    lines.push("");
    lines.push("Flagged by judge (overall ≤ 2):");
    for (const item of summary.flagged) lines.push(`- ${item.id} (${item.overall}): ${item.reason}`);
  }
  lines.push("");
  lines.push("## Scenarios");
  lines.push("");
  lines.push("| id | delivered | checks | judge | ms | message |");
  lines.push("|---|---|---|---|---|---|");
  for (const row of run.rows) {
    const applicable = row.checks.filter((check) => check.status !== "skip");
    const passed = applicable.filter((check) => check.status === "pass").length;
    const delivered = row.stage === "ok" ? "yes" : row.stage;
    const message = row.stage === "ok" ? cell(row.message) : cell(`(blocked: ${row.stageDetail ?? "unknown"})`);
    lines.push(`| ${row.id} | ${delivered} | ${row.stage === "ok" ? `${passed}/${applicable.length}` : "–"} | ${row.judge ? row.judge.overall : "–"} | ${row.latencyMs} | ${message} |`);
  }
  lines.push("");
  lines.push("## Details");
  for (const row of run.rows) {
    lines.push("");
    lines.push(`### ${row.id} — ${row.title}`);
    lines.push("");
    lines.push(`Fixture \`${row.fixture}\` · kind \`${row.kind}\` · ${row.provider ?? "no provider"}/${row.model ?? "–"} · ${row.latencyMs} ms`);
    lines.push("");
    lines.push(`Top finding: ${row.topDiagnostic ? `[${row.topDiagnostic.severity}] ${row.topDiagnostic.code} — ${row.topDiagnostic.message}` : "none"}`);
    lines.push("");
    lines.push(`Reply: ${row.stage === "ok" ? row.message : `*(not delivered at ${row.stage}: ${row.stageDetail ?? "unknown"})*`}`);
    if (row.stage !== "ok" && row.rawText) lines.push(`Raw provider text: ${cell(row.rawText, 300)}`);
    lines.push("");
    lines.push(`Highlights${row.replyMode === "tools" ? (row.viaTool ? " (via tool)" : " (tool not used)") : ""}: ${[...row.highlightNodeIds, ...row.highlightLinkIds].join(", ") || "none"}${row.highlightReason ? ` — "${row.highlightReason}"` : ""}${row.rawHighlightNodeIds.length + row.rawHighlightLinkIds.length !== row.highlightNodeIds.length + row.highlightLinkIds.length ? ` (raw: ${[...row.rawHighlightNodeIds, ...row.rawHighlightLinkIds].join(", ")})` : ""}`);
    lines.push("");
    for (const check of row.checks) lines.push(`- ${check.status === "pass" ? "PASS" : check.status === "fail" ? "FAIL" : "skip"} \`${check.id}\` — ${check.detail}`);
    if (row.judge) {
      lines.push("");
      lines.push(`Judge: overall ${row.judge.overall} (${JUDGE_CRITERIA.map((criterion) => `${criterion} ${row.judge![criterion]}`).join(", ")}) — ${row.judge.reason}`);
    } else if (row.judgeDetail) {
      lines.push("");
      lines.push(`Judge: ${row.judgeDetail}`);
    }
  }
  lines.push("");
  lines.push("## What the checks mean");
  lines.push("");
  for (const id of CHECK_IDS) lines.push(`- \`${id}\`: ${CHECK_MEANINGS[id]}`);
  lines.push("");
  return lines.join("\n");
}

export function writeReport(run: EvalRun, dir: string) {
  mkdirSync(dir, { recursive: true });
  const stamp = run.meta.finishedAt.replace(/[:.]/g, "-").replace(/Z$/, "");
  const markdown = buildMarkdown(run);
  const json = JSON.stringify(run, null, 2);
  const markdownPath = join(dir, `guide-${stamp}.md`);
  writeFileSync(markdownPath, markdown);
  writeFileSync(join(dir, `guide-${stamp}.json`), json);
  writeFileSync(join(dir, "latest.md"), markdown);
  writeFileSync(join(dir, "latest.json"), json);
  return { markdownPath, latestPath: join(dir, "latest.md") };
}
