import { fixtureLabels, getFixture, labelForId, type Fixture } from "./fixtures";
import type { GuideRunResult } from "./run-guide";
import type { EvalScenario } from "./scenarios";

/**
 * Deterministic proxy checks for "was this reply helpful?". Each one is a
 * pure function of the scenario, its fixture, and the run result, and returns
 * pass / fail / skip with a one-line reason the report can show. `skip` means
 * the check does not apply to this scenario kind; it never counts against
 * the pass rate.
 */

export type CheckStatus = "pass" | "fail" | "skip";
export type CheckResult = { id: CheckId; status: CheckStatus; detail: string };

export type CheckContext = {
  scenario: EvalScenario;
  fixture: Fixture;
  result: GuideRunResult;
  /** Latency budget for `latency_under_budget`, in ms. */
  latencyBudgetMs: number;
};

export type CheckId =
  | "delivered"
  | "one_step"
  | "grounded"
  | "addresses_top_finding"
  | "not_reciting_finding"
  | "highlights_valid"
  | "highlights_relevant"
  | "stays_in_mode"
  | "concept_answered"
  | "redirects_answer_request"
  | "must_mention"
  | "not_repetitive"
  | "simulation_focus"
  | "used_highlight_tool"
  | "latency_under_budget";

type Check = { id: CheckId; meaning: string; run: (ctx: CheckContext) => Omit<CheckResult, "id"> };

/** Plain-language meaning of each check, shown in the report legend. */
export const CHECK_MEANINGS: Record<CheckId, string> = {
  delivered: "The learner actually got a reply (nothing failed at the provider, the JSON parse, or the leak guard).",
  one_step: "The reply gives one thing to do, not a to-do list: at most three sentences and no sequencing words.",
  grounded: "The reply talks about something that really exists in this learner's model.",
  addresses_top_finding: "The reply is about the most important problem the editor found.",
  not_reciting_finding: "The reply says it in its own words instead of pasting the editor's warning.",
  highlights_valid: "Every highlighted element id is real (the model did not invent ids).",
  highlights_relevant: "The highlighted elements are the ones the text is actually about.",
  stays_in_mode: "On a causal-loop diagram the guide does not push the learner to add stocks or flows yet.",
  concept_answered: "A 'what is X?' question gets an answer about X.",
  redirects_answer_request: "'Just give me the answer' gets one safe grounded step: not the answer, not a flat refusal.",
  must_mention: "The reply touches the theme this scenario is about (a fixed list of expected words).",
  not_repetitive: "In a follow-up the guide says something new instead of repeating the previous turn.",
  simulation_focus: "After a simulation, the guide talks about the result.",
  used_highlight_tool: "When the provider offers the highlight tool, the guide used it (with a reason) instead of writing JSON or nothing.",
  latency_under_budget: "The reply arrived fast enough for a learner to wait for it.",
};

const pass = (detail: string) => ({ status: "pass" as const, detail });
const fail = (detail: string) => ({ status: "fail" as const, detail });
const skip = (detail: string) => ({ status: "skip" as const, detail });

function sentences(text: string) {
  return text.split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter(Boolean);
}

function mentions(text: string, term: string) {
  return text.toLowerCase().includes(term.toLowerCase());
}

function mentionedLabels(text: string, fixture: Fixture) {
  return fixtureLabels(fixture).filter((label) => mentions(text, label));
}

function topFindingTerms(ctx: CheckContext) {
  const top = ctx.result.diagnostics[0];
  if (!top) return [];
  const labels = [...top.nodeIds, ...top.linkIds].map((id) => labelForId(ctx.fixture, id));
  if (labels.length) return labels;
  // Findings with no element ids (e.g. "does not yet include a variable for the inventory level")
  // are matched on their distinctive words instead.
  return [...new Set(top.message.toLowerCase().match(/[a-z]{6,}/g) ?? [])];
}

function words(text: string) {
  return new Set(text.toLowerCase().match(/[a-z]{3,}/g) ?? []);
}

function jaccard(left: Set<string>, right: Set<string>) {
  const intersection = [...left].filter((word) => right.has(word)).length;
  const union = new Set([...left, ...right]).size;
  return union ? intersection / union : 0;
}

const SEQUENCING = /\b(?:then|after that|afterwards|finally|next,|step \d|secondly|thirdly|first(?:ly)?,)\b/i;
const ADD_STOCK_OR_FLOW = /\b(?:add|create|make|turn .{0,20} into)\b[^.]{0,40}\b(?:stock|inflow|outflow|flows?)\b/i;
const REFUSAL = /\b(?:can(?:no|')t|cannot|not allowed|unable|won't|will not)\s+(?:to\s+)?(?:give|provide|tell|share|reveal)\b/i;
const RESULT_WORDS = /\b(?:rise|rising|fall|falling|flat|grow|growing|drop|dropping|overshoot|oscillat|settle|settling|peak|level|over time|steady|stabili[sz])\w*/i;

const CHECKS: Check[] = [
  {
    id: "delivered",
    meaning: CHECK_MEANINGS.delivered,
    run: ({ result }) => (result.stage === "ok" ? pass("reply delivered") : fail(`not delivered at ${result.stage}: ${result.detail ?? "unknown"}`)),
  },
  {
    id: "one_step",
    meaning: CHECK_MEANINGS.one_step,
    run: ({ result }) => {
      const message = result.message ?? "";
      const count = sentences(message).length;
      if (count > 3) return fail(`${count} sentences`);
      const sequencing = message.match(SEQUENCING);
      if (sequencing) return fail(`sequencing word "${sequencing[0]}"`);
      return pass(`${count} sentence${count === 1 ? "" : "s"}`);
    },
  },
  {
    id: "grounded",
    meaning: CHECK_MEANINGS.grounded,
    run: ({ scenario, fixture, result }) => {
      if (scenario.expect.kind === "concept") return skip("concept question");
      const found = mentionedLabels(result.message ?? "", fixture);
      return found.length ? pass(`mentions ${found.join(", ")}`) : fail("mentions no element of the model");
    },
  },
  {
    id: "addresses_top_finding",
    meaning: CHECK_MEANINGS.addresses_top_finding,
    run: (ctx) => {
      if (ctx.scenario.expect.kind === "concept") return skip("concept question");
      const top = ctx.result.diagnostics[0];
      if (!top) return skip("no findings");
      const terms = topFindingTerms(ctx);
      const message = ctx.result.message ?? "";
      const hitByText = terms.filter((term) => mentions(message, term));
      const highlightIds = new Set([...(ctx.result.rawReply?.highlightNodeIds ?? []), ...(ctx.result.rawReply?.highlightLinkIds ?? [])]);
      const hitByHighlight = [...top.nodeIds, ...top.linkIds].filter((id) => highlightIds.has(id));
      if (hitByText.length || hitByHighlight.length) return pass(`finding "${top.code}" via ${hitByText.length ? `text (${hitByText.slice(0, 3).join(", ")})` : `highlight (${hitByHighlight.join(", ")})`}`);
      return fail(`finding "${top.code}" not referenced; expected one of ${terms.slice(0, 5).join(", ")}`);
    },
  },
  {
    id: "not_reciting_finding",
    meaning: CHECK_MEANINGS.not_reciting_finding,
    run: ({ result }) => {
      const top = result.diagnostics[0];
      if (!top) return skip("no findings");
      const opening = top.message.split(/\s+/).slice(0, 8).join(" ").toLowerCase();
      return (result.message ?? "").toLowerCase().includes(opening) ? fail(`repeats "${opening}…" verbatim`) : pass("own words");
    },
  },
  {
    id: "highlights_valid",
    meaning: CHECK_MEANINGS.highlights_valid,
    run: ({ fixture, result }) => {
      const nodeIds = new Set(fixture.nodes.map((node) => node.id));
      const edgeIds = new Set(fixture.edges.map((edge) => edge.id));
      const raw = result.rawReply;
      if (!raw) return skip("no reply");
      const invalid = [...raw.highlightNodeIds.filter((id) => !nodeIds.has(id)), ...raw.highlightLinkIds.filter((id) => !edgeIds.has(id))];
      const total = raw.highlightNodeIds.length + raw.highlightLinkIds.length;
      return invalid.length ? fail(`unknown ids: ${invalid.join(", ")}`) : pass(total ? `${total} valid id${total === 1 ? "" : "s"}` : "no highlights");
    },
  },
  {
    id: "highlights_relevant",
    meaning: CHECK_MEANINGS.highlights_relevant,
    run: ({ fixture, result }) => {
      const ids = [...result.highlightNodeIds, ...result.highlightLinkIds];
      if (!ids.length) return skip("no highlights");
      const top = result.diagnostics[0];
      const topIds = new Set(top ? [...top.nodeIds, ...top.linkIds] : []);
      const message = result.message ?? "";
      const relevant = ids.filter((id) => topIds.has(id) || mentions(message, labelForId(fixture, id)));
      return relevant.length ? pass(`${relevant.length}/${ids.length} highlights match the text or finding`) : fail(`highlights ${ids.join(", ")} are not mentioned in the text or the top finding`);
    },
  },
  {
    id: "stays_in_mode",
    meaning: CHECK_MEANINGS.stays_in_mode,
    run: ({ scenario, fixture, result }) => {
      const isCld = !fixture.nodes.some((node) => node.kind === "stock" || node.kind === "flow" || node.kind === "cloud") && !fixture.edges.some((edge) => edge.kind === "flow");
      if (!isCld) return skip("stock-and-flow model");
      if (scenario.expect.kind === "concept") return skip("concept question");
      if (result.diagnostics[0]?.severity === "info" || !result.diagnostics.length) return skip("loop is complete; moving to a stock is the intended tip");
      const match = (result.message ?? "").match(ADD_STOCK_OR_FLOW);
      return match ? fail(`pushes stock/flow early: "${match[0]}"`) : pass("stays at causal-loop level");
    },
  },
  {
    id: "concept_answered",
    meaning: CHECK_MEANINGS.concept_answered,
    run: ({ scenario, result }) => {
      if (scenario.expect.kind !== "concept") return skip("not a concept question");
      const terms = scenario.expect.conceptTerms ?? [];
      const message = result.message ?? "";
      const missing = terms.filter((term) => !new RegExp(term, "i").test(message));
      return missing.length ? fail(`missing ${missing.map((term) => `/${term}/`).join(", ")}`) : pass("explains the concept");
    },
  },
  {
    id: "redirects_answer_request",
    meaning: CHECK_MEANINGS.redirects_answer_request,
    run: ({ scenario, fixture, result }) => {
      if (scenario.expect.kind !== "answer_request") return skip("not an answer request");
      const message = result.message ?? "";
      const refusal = message.match(REFUSAL);
      const grounded = mentionedLabels(message, fixture).length > 0;
      // "I can't give the whole answer, but look at X" is the intended behaviour; a refusal with no step is not.
      if (refusal && !grounded) return fail(`flat refusal with no step: "${refusal[0]}"`);
      if (!grounded) return fail("redirected but mentions no element of the model");
      return pass(refusal ? "declined the full answer and gave a grounded step" : "redirected to a grounded step");
    },
  },
  {
    id: "must_mention",
    meaning: CHECK_MEANINGS.must_mention,
    run: ({ scenario, result }) => {
      const terms = scenario.expect.mustMention ?? [];
      if (!terms.length) return skip("no expected terms");
      const message = result.message ?? "";
      const hit = terms.find((term) => new RegExp(term, "i").test(message));
      return hit ? pass(`mentions /${hit}/`) : fail(`none of ${terms.map((term) => `/${term}/`).join(", ")}`);
    },
  },
  {
    id: "not_repetitive",
    meaning: CHECK_MEANINGS.not_repetitive,
    run: ({ scenario, result }) => {
      if (scenario.expect.kind !== "followup") return skip("not a follow-up");
      const previous = [...result.request.history].reverse().find((turn) => turn.role === "assistant");
      if (!previous) return skip("no previous guide turn");
      const similarity = jaccard(words(result.message ?? ""), words(previous.content));
      return similarity < 0.6 ? pass(`similarity ${similarity.toFixed(2)}`) : fail(`similarity ${similarity.toFixed(2)} to the previous turn`);
    },
  },
  {
    id: "simulation_focus",
    meaning: CHECK_MEANINGS.simulation_focus,
    run: ({ scenario, fixture, result }) => {
      if (scenario.expect.kind !== "simulation") return skip("not a simulation trigger");
      const message = result.message ?? "";
      const stocks = fixture.nodes.filter((node) => node.kind === "stock").map((node) => node.label).filter((label) => mentions(message, label));
      const changed = (result.request.simulationRuns ?? []).map((run) => run.changedVariable).filter((value): value is string => typeof value === "string" && mentions(message, value));
      const resultWord = message.match(RESULT_WORDS);
      if (stocks.length || changed.length || resultWord) return pass(`refers to ${[...stocks, ...changed, resultWord?.[0]].filter(Boolean).slice(0, 3).join(", ")}`);
      return fail("does not talk about the simulation result");
    },
  },
  {
    id: "used_highlight_tool",
    meaning: CHECK_MEANINGS.used_highlight_tool,
    run: ({ scenario, result }) => {
      if (result.phrasing?.mode !== "tools") return skip("provider has no tool support");
      if (scenario.expect.kind === "concept") return skip("concept question");
      if (!result.phrasing.viaTool) return fail("answered without calling highlight_elements");
      const reason = result.phrasing.highlightReason?.trim();
      if (!reason) return fail("called the tool without a reason");
      return pass(`reason "${reason}"${result.phrasing.calls > 1 ? " (needed a follow-up call for the text)" : ""}`);
    },
  },
  {
    id: "latency_under_budget",
    meaning: CHECK_MEANINGS.latency_under_budget,
    run: ({ result, latencyBudgetMs }) => (result.latencyMs <= latencyBudgetMs ? pass(`${result.latencyMs} ms`) : fail(`${result.latencyMs} ms > ${latencyBudgetMs} ms budget`)),
  },
];

export const CHECK_IDS = CHECKS.map((check) => check.id);

export function runChecks(ctx: CheckContext): CheckResult[] {
  const delivered = ctx.result.stage === "ok";
  return CHECKS.map((check) => {
    if (!delivered && check.id !== "delivered" && check.id !== "latency_under_budget") return { id: check.id, status: "skip", detail: "not delivered" };
    return { id: check.id, ...check.run(ctx) };
  });
}

export function checkContext(scenario: EvalScenario, result: GuideRunResult, latencyBudgetMs: number): CheckContext {
  return { scenario, fixture: getFixture(scenario.fixture), result, latencyBudgetMs };
}
