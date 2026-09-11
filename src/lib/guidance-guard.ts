import { isDirectAnswerRequest, type InterventionDecision, type InterventionRequest } from "@/lib/intervention";

/**
 * Post-generation checks that keep guidance to one step and stop it from
 * leaking the task solution. The guard is deterministic and runs on every
 * provider reply; a rejection triggers one stricter retry and then the
 * neutral unavailable error. Task-key facts arrive pre-resolved as label pairs
 * and regexes so the answer key itself never leaves the server module.
 */

export type GuardRejection =
  | "too_long"
  | "markdown"
  | "answer_key_phrase"
  | "multi_step"
  | "explicit_edit"
  | "equation_literal"
  | "task_key_link"
  | "task_key_equation"
  | "explanation_for_answer_request"
  | "target_not_mentioned";

export type GuardResult = { ok: true } | { ok: false; reason: GuardRejection; detail: string };

export type TaskLeakPatterns = {
  /** Label pairs (either order) that must not be joined by a link verb in one sentence. */
  forbiddenLinkPairs: Array<[string, string]>;
  /** Equation shapes from the answer key that must never appear. */
  forbiddenEquationFragments: RegExp[];
};

const ANSWER_KEY_PHRASES = /\b(?:complete model|whole model|full model|answer key|correct answer|final answer|the answer is|the solution is|here is the solution|here's the solution|for example|e\.g\.|here is)\b/i;
const LIST_MARKERS = /(?:^|\n)\s*(?:\d+[.)]|[-*•])\s/;
const SEQUENCE_MARKERS = /\b(?:first|firstly|second|secondly|third|then|after that|finally|lastly)\b/gi;
/** Imperatives that name the exact edit: "add an arrow from X to Y", "connect X to Y", "set X to 5". */
const EXPLICIT_EDIT = /\b(?:add|draw|create|connect|link|set|change|make|write|enter|type|use|rename|delete|remove)\b[^.!?]{0,60}\b(?:arrow|link|connection|flow|from\b[^.!?]{0,40}\bto\b|equation\b[^.!?]{0,20}\b(?:to|=)|to\s+(?:be\s+)?[\d(]|=)/i;
/** An equation written out: "x = y / z", "orders = gap / delay", "inventory * 0.2". */
const EQUATION_LITERAL = /[A-Za-z_][A-Za-z0-9_ ]*\s*=\s*[A-Za-z0-9_(]|[A-Za-z0-9_)]\s*[*/^]\s*[A-Za-z0-9_(]/;
const LINK_VERB = /\b(?:connect|link|arrow|draw|add|point|feed|flow)\w*\b/i;

function sentences(message: string) {
  return message.split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter(Boolean);
}

function mentionsPairInOneSentence(message: string, pair: [string, string]) {
  const [left, right] = pair.map((label) => label.toLowerCase());
  return sentences(message).some((sentence) => {
    const lower = sentence.toLowerCase();
    return lower.includes(left) && lower.includes(right) && LINK_VERB.test(sentence);
  });
}

export function checkGuidance(message: string, request: InterventionRequest, decision: InterventionDecision, taskLeaks?: TaskLeakPatterns): GuardResult {
  const text = message.trim();
  const action = decision.action;

  if (LIST_MARKERS.test(text) || (text.match(SEQUENCE_MARKERS) ?? []).length >= 2) return { ok: false, reason: "multi_step", detail: "give exactly one step, not a sequence" };
  if (text.length > 420 || text.split(/\s+/).length > 60) return { ok: false, reason: "too_long", detail: "the reply must be at most two short sentences" };
  if (sentences(text).length > 2) return { ok: false, reason: "too_long", detail: "the reply must be at most two sentences" };
  if (text.includes("```") || /[*_#]{2}/.test(text)) return { ok: false, reason: "markdown", detail: "plain text only, no markdown" };
  if (ANSWER_KEY_PHRASES.test(text)) return { ok: false, reason: "answer_key_phrase", detail: "do not refer to an answer key, solution, or examples" };

  // The task key applies to every rung: a "general example" that reproduces
  // the assessed structure is still a leak.
  if (taskLeaks) {
    for (const pattern of taskLeaks.forbiddenEquationFragments) {
      if (pattern.test(text)) return { ok: false, reason: "task_key_equation", detail: "do not reproduce the task's equation" };
    }
    for (const pair of taskLeaks.forbiddenLinkPairs) {
      if (mentionsPairInOneSentence(text, pair)) return { ok: false, reason: "task_key_link", detail: "do not tell the learner which two elements to connect" };
    }
  }

  if (action === "explanation") {
    if (isDirectAnswerRequest(request.question)) return { ok: false, reason: "explanation_for_answer_request", detail: "the learner asked for the answer; give one next step instead" };
    return { ok: true };
  }

  if (EXPLICIT_EDIT.test(text)) return { ok: false, reason: "explicit_edit", detail: "do not name the exact edit to make; describe where to look or what is wrong" };
  if (EQUATION_LITERAL.test(text)) return { ok: false, reason: "equation_literal", detail: "do not write out an equation or formula" };

  // Placeholder labels ("New stock", "New variable") are not names the learner
  // chose, so a reply that says "the stock" is still anchored to the target.
  const targetLabels = request.nodes
    .filter((node) => decision.targetNodeIds.includes(node.id))
    .flatMap((node) => {
      const label = node.label.trim().toLowerCase();
      if (!label) return [];
      const placeholder = label.match(/^new\s+(.+)$/);
      return placeholder ? [label, placeholder[1].trim()] : [label];
    });
  const targetLinkLabels = request.edges
    .filter((edge) => decision.targetLinkIds.includes(edge.id))
    .map((edge) => edge.label?.trim().toLowerCase() ?? "")
    .filter(Boolean);
  const labels = [...targetLabels, ...targetLinkLabels];
  if (labels.length && !labels.some((label) => text.toLowerCase().includes(label))) {
    return { ok: false, reason: "target_not_mentioned", detail: `mention the approved target by its exact label ("${labels[0]}")` };
  }
  return { ok: true };
}
