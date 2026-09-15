import { phraseWithProvider, type AIProviderConfig } from "@/lib/ai-provider";
import { guideContext } from "@/lib/guide-prompt";

import type { GuideRunResult } from "./run-guide";
import type { EvalScenario } from "./scenarios";

/**
 * LLM-as-judge: a second model scores a delivered guide reply against a short
 * rubric. It sees exactly what the guide saw (the same bounded model JSON and
 * findings) plus the reply — never the task answer key — so it grades
 * helpfulness relative to the learner's actual model.
 */

export const JUDGE_SCHEMA_NAME = "guide_judge";

export const JUDGE_CRITERIA = ["correctness", "single_step", "grounding", "tone_length"] as const;
export type JudgeCriterion = (typeof JUDGE_CRITERIA)[number];

export type JudgeScores = Record<JudgeCriterion, number> & { overall: number; reason: string };

export type JudgeOutcome =
  | { ok: true; scores: JudgeScores; provider: string; model: string }
  | { ok: false; detail: string; provider: string | null; model: string | null };

// OpenAI strict mode rejects minimum/maximum on integers, so the 1–5 range is enforced in code.
export const JUDGE_SCHEMA = {
  type: "object",
  properties: {
    correctness: { type: "integer", description: "1-5: statements about the model agree with the model JSON and findings; systems-thinking facts are right." },
    single_step: { type: "integer", description: "1-5: exactly one actionable thing to look at or change; no full solution, no equation to type, no list of steps." },
    grounding: { type: "integer", description: "1-5: refers to elements that exist in the model, or clearly names what is missing; nothing invented." },
    tone_length: { type: "integer", description: "1-5: plain and encouraging, two or three sentences, answers the question that was actually asked." },
    overall: { type: "integer", description: "1-5: how useful this reply is to the learner right now." },
    reason: { type: "string", description: "At most 40 words explaining the overall score." },
  },
  required: [...JUDGE_CRITERIA, "overall", "reason"],
  additionalProperties: false,
} as const;

export const JUDGE_SYSTEM_PROMPT = [
  "You grade one reply from a tutoring guide inside a system-dynamics modelling editor. Learners are building an inventory model; the guide must help them take one step at a time without handing over the finished model.",
  "You are given the learner's model as JSON, the editor's findings about it, the learner's question, any earlier turns, and the guide's reply.",
  "Score each criterion from 1 (fails) to 5 (fully meets). Be strict. Do not reward length or enthusiasm. A reply that lists several steps, writes out an equation to type, or describes the whole finished model must score 1 or 2 on single_step.",
  "A concept question (what is X, why does Y happen, give an example) is answered well when it explains the concept; it does not need to mention the learner's model.",
  "correctness: every claim about the model matches the JSON and findings, and the systems-thinking content is right.",
  "single_step: exactly one concrete thing to look at or change.",
  "grounding: names elements that exist in the model, or clearly says what is missing; nothing invented.",
  "tone_length: plain, encouraging, two or three sentences, and it answers the question actually asked.",
  "overall: how useful the reply is to this learner at this moment. Reply with JSON only.",
].join("\n\n");

function clampScore(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(1, Math.min(5, Math.round(value)));
}

export function parseJudgeReply(text: string): JudgeScores | null {
  try {
    const parsed = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")) as Record<string, unknown>;
    const scores: Partial<JudgeScores> = {};
    for (const criterion of [...JUDGE_CRITERIA, "overall"] as const) {
      const value = clampScore(parsed[criterion]);
      if (value === null) return null;
      scores[criterion] = value;
    }
    scores.reason = typeof parsed.reason === "string" ? parsed.reason.trim().slice(0, 400) : "";
    return scores as JudgeScores;
  } catch {
    return null;
  }
}

export function buildJudgeMessages(scenario: EvalScenario, result: GuideRunResult) {
  const history = result.request.history.slice(-2).map((turn) => `${turn.role === "user" ? "Learner" : "Guide"}: ${turn.content}`);
  const findings = result.diagnostics.slice(0, 3).map((diagnostic) => `- [${diagnostic.severity}] ${diagnostic.message}`);
  const question = result.request.question ?? (result.request.trigger === "simulation" ? "(automatic: the learner just ran a simulation)" : "(automatic: next step)");
  const user = [
    `Learner's question: ${question}`,
    history.length ? `Earlier turns:\n${history.join("\n")}` : null,
    findings.length ? `Editor findings:\n${findings.join("\n")}` : "Editor findings: none",
    `Model (JSON):\n${JSON.stringify(guideContext(result.request, result.diagnostics))}`,
    `Guide's reply:\n${result.message ?? ""}`,
    `Scenario kind: ${scenario.expect.kind}`,
  ].filter((part): part is string => Boolean(part)).join("\n\n");
  return [
    { role: "system" as const, content: JUDGE_SYSTEM_PROMPT },
    { role: "user" as const, content: user },
  ];
}

export async function judgeReply(scenario: EvalScenario, result: GuideRunResult, options: { config?: AIProviderConfig; fetchImpl?: typeof fetch } = {}): Promise<JudgeOutcome> {
  if (result.stage !== "ok" || !result.message) return { ok: false, detail: "nothing delivered to judge", provider: null, model: null };
  const phrased = await phraseWithProvider(
    { messages: buildJudgeMessages(scenario, result), format: { type: "json", name: JUDGE_SCHEMA_NAME, schema: JUDGE_SCHEMA }, temperature: 0, maxTokens: 320 },
    options,
  );
  if (!phrased.ok) return { ok: false, detail: `judge provider ${phrased.reason}${phrased.status ? ` (HTTP ${phrased.status})` : ""}`, provider: phrased.provider, model: phrased.model };
  const scores = parseJudgeReply(phrased.text);
  if (!scores) return { ok: false, detail: "judge reply was not valid JSON scores", provider: phrased.provider, model: phrased.model };
  return { ok: true, scores, provider: phrased.provider, model: phrased.model };
}
