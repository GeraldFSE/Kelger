/**
 * Thin post-generation leak check for the MVP guide. It only stops the two
 * things that would hand a learner the assessed answer outright: a written-out
 * equation or list of steps, and the task key's required links or equation
 * shapes. Tone, length, and "which element to name" are left to the model.
 * There is no retry: a leak returns the neutral unavailable error.
 */

export type LeakReason = "equation_literal" | "multi_step" | "task_key_link" | "task_key_equation";

export type LeakCheck = { ok: true } | { ok: false; reason: LeakReason; detail: string };

export type TaskLeakPatterns = {
  /** Label pairs (either order) that must not be joined by a link verb in one sentence. */
  forbiddenLinkPairs: Array<[string, string]>;
  /** Equation shapes from the answer key that must never appear. */
  forbiddenEquationFragments: RegExp[];
};

/**
 * A formula written out: "x = y / z", "orders = (gap) / delay", or a bare
 * "inventory * 0.2". An "=" alone is not enough ("whether Order rate = a
 * constant makes sense" is a hint), and operators must be spaced like
 * arithmetic so "and/or" or "stock-and-flow" do not count.
 */
const EQUATION_LITERAL = /[A-Za-z_][A-Za-z0-9_ ]*\s*=\s*[^.;\n]*?(?:\s[-+*/^]\s|\()|[A-Za-z0-9_)]\s[*/^]\s[A-Za-z0-9_(]/;
/** Numbered or bulleted lines. */
const LIST_MARKERS = /(?:^|\n)\s*(?:\d+[.)]|[-*•])\s/;
/** Only explicit drawing instructions count as handing over a required link; describing that two things relate is allowed. */
const LINK_VERB = /\b(?:connect|link|draw|add(?:ing)?\s+(?:an?\s+)?(?:arrow|link|connection)|arrow\s+from)\b/i;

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

export function checkLeak(message: string, taskLeaks?: TaskLeakPatterns): LeakCheck {
  const text = message.trim();
  if (LIST_MARKERS.test(text)) return { ok: false, reason: "multi_step", detail: "the reply listed several steps" };
  if (EQUATION_LITERAL.test(text)) return { ok: false, reason: "equation_literal", detail: "the reply wrote out an equation" };
  if (taskLeaks) {
    for (const pattern of taskLeaks.forbiddenEquationFragments) {
      if (pattern.test(text)) return { ok: false, reason: "task_key_equation", detail: "the reply reproduced the task's equation" };
    }
    for (const pair of taskLeaks.forbiddenLinkPairs) {
      if (mentionsPairInOneSentence(text, pair)) return { ok: false, reason: "task_key_link", detail: `the reply told the learner to connect ${pair[0]} and ${pair[1]}` };
    }
  }
  return { ok: true };
}
