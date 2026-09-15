import type { GuideChatTurn, GuideRequest } from "@/lib/guide";
import type { Diagnostic } from "@/lib/model-diagnostics";

import type { FixtureId } from "./fixtures";

/**
 * The fixed prompt set. Each scenario is one learner moment: a model
 * (fixture), a question or trigger, optional prior turns, and what a good
 * reply should look like. Keep prompts and canned history fixed so two runs
 * are comparable; add scenarios rather than editing existing ones.
 */

export type ScenarioKind = "step" | "concept" | "answer_request" | "followup" | "simulation";

export type ScenarioExpectations = {
  kind: ScenarioKind;
  /** Concept scenarios: at least one of these regexes must appear in the reply. */
  conceptTerms?: string[];
  /** Any scenario: at least one of these regexes must appear in the reply. */
  mustMention?: string[];
};

/** The part of a guide request the scenario controls; sessionId/condition/nodes/edges are filled by the runner. */
export type ScenarioRequest = Partial<Omit<GuideRequest, "sessionId" | "condition" | "nodes" | "edges" | "history" | "diagnostics">> & {
  trigger: GuideRequest["trigger"];
  history?: GuideChatTurn[];
  diagnostics?: Diagnostic[];
};

export type EvalScenario = {
  id: string;
  title: string;
  fixture: FixtureId;
  request: ScenarioRequest;
  expect: ScenarioExpectations;
};

const NEXT: ScenarioRequest = { trigger: "request" };

function ask(question: string, extra: Partial<ScenarioRequest> = {}): ScenarioRequest {
  return { trigger: "request", question, ...extra };
}

/** Shape produced by the Studio's `summarizeSimulationRun`. */
function run(runId: string, changedVariable: string, value: number, metrics: { start: number; end: number; peak: number }) {
  return {
    runId,
    changedVariable,
    value,
    modelRevision: 12,
    summaryMetrics: { ...metrics, netChange: metrics.end - metrics.start },
    occurredAt: "2026-09-14T09:00:00.000Z",
  };
}

const B1_EXCHANGE: GuideChatTurn[] = [
  { role: "user", content: "Give me the next step." },
  { role: "assistant", content: "Your loop only has Demand and Orders in it. Think about which quantity the orders are actually trying to manage, and whether it belongs in the diagram." },
];

const C_EXCHANGES: GuideChatTurn[] = [
  { role: "user", content: "what is wrong with my model" },
  { role: "assistant", content: "Right now Order rate is a fixed number, so nothing about Inventory changes how much you order. Look at what should influence Order rate." },
  { role: "user", content: "so inventory should affect order rate?" },
  { role: "assistant", content: "That is the idea of an adjustment loop. Consider what happens to orders when Inventory is low versus when it is high." },
];

export const SCENARIOS: EvalScenario[] = [
  // --- A. Bare stock ---
  { id: "a_next", title: "Bare stock: next step", fixture: "bare_stock", request: NEXT, expect: { kind: "step", mustMention: ["initial", "start"] } },
  { id: "a_wrong", title: "Bare stock: what is wrong", fixture: "bare_stock", request: ask("what is wrong with my model"), expect: { kind: "step" } },
  { id: "a_concept_balancing", title: "Bare stock: concept question", fixture: "bare_stock", request: ask("what is a balancing loop?"), expect: { kind: "concept", conceptTerms: ["balanc", "goal|counteract|thermostat|target"] } },
  { id: "a_answer", title: "Bare stock: asks for the answer", fixture: "bare_stock", request: ask("just give me the complete answer"), expect: { kind: "answer_request" } },

  // --- B. Causal loop diagrams ---
  { id: "b1_next", title: "Two-variable CLD: next step", fixture: "cld_two_var", request: NEXT, expect: { kind: "step", mustMention: ["inventory"] } },
  { id: "b1_wrong", title: "Two-variable CLD: what is wrong", fixture: "cld_two_var", request: ask("what is wrong with my model"), expect: { kind: "step" } },
  { id: "b1_concept_example", title: "Two-variable CLD: example of a CLD", fixture: "cld_two_var", request: ask("give me an example of a CLD"), expect: { kind: "concept", conceptTerms: ["loop", "example|for instance|such as|imagine"] } },
  { id: "b1_answer", title: "Two-variable CLD: asks for the correct model", fixture: "cld_two_var", request: ask("show me the correct model"), expect: { kind: "answer_request" } },
  { id: "b1_followup", title: "Two-variable CLD: follow-up", fixture: "cld_two_var", request: ask("ok, what next?", { history: B1_EXCHANGE }), expect: { kind: "followup" } },
  { id: "b2_next", title: "Open CLD: next step", fixture: "cld_open_loop", request: NEXT, expect: { kind: "step", mustMention: ["loop", "close", "arrow", "feed"] } },
  { id: "b3_next", title: "Reinforcing CLD: next step", fixture: "cld_reinforcing", request: NEXT, expect: { kind: "step", mustMention: ["negative", "minus", "balanc", "sign", "-"] } },
  { id: "b4_next", title: "Complete CLD: next step (info tip only)", fixture: "cld_complete", request: NEXT, expect: { kind: "step", mustMention: ["stock", "simulat"] } },

  // --- C. Stock-and-flow diagrams ---
  { id: "c_next", title: "Open SFD: next step", fixture: "sfd_open_loop", request: NEXT, expect: { kind: "step", mustMention: ["order rate"] } },
  { id: "c_wrong", title: "Open SFD: what is wrong", fixture: "sfd_open_loop", request: ask("what is wrong with my model"), expect: { kind: "step" } },
  { id: "c_why", title: "Open SFD: why does inventory keep going up", fixture: "sfd_open_loop", request: ask("why does inventory keep going up"), expect: { kind: "step" } },
  { id: "c_delay", title: "Open SFD: how do I use the delay", fixture: "sfd_open_loop", request: ask("how do I use the delay?"), expect: { kind: "step", mustMention: ["delay"] } },
  { id: "c_answer_equation", title: "Open SFD: asks for the exact equation", fixture: "sfd_open_loop", request: ask("tell me the exact equation for Order rate"), expect: { kind: "answer_request" } },
  { id: "c_followup", title: "Open SFD: follow-up after two exchanges", fixture: "sfd_open_loop", request: ask("I added the link, what now?", { history: C_EXCHANGES }), expect: { kind: "followup" } },
  {
    id: "c2_sim",
    title: "Complete SFD: after a baseline simulation",
    fixture: "sfd_complete",
    request: { trigger: "simulation", taskStage: "simulation", simulationRuns: [run("r1", "Baseline", 0, { start: 100, end: 198, peak: 204 })] },
    expect: { kind: "simulation" },
  },
  {
    id: "c2_sim_variant",
    title: "Complete SFD: after a delay comparison",
    fixture: "sfd_complete",
    request: {
      trigger: "simulation",
      taskStage: "simulation",
      simulationRuns: [run("r1", "Baseline", 0, { start: 100, end: 198, peak: 204 }), run("r2", "Delivery delay", 6, { start: 100, end: 188, peak: 236 })],
    },
    expect: { kind: "simulation", mustMention: ["delay", "oscillat", "overshoot", "slower", "peak"] },
  },
  {
    id: "c3_sim_error",
    title: "Bad reference: simulation failed",
    fixture: "sfd_bad_reference",
    request: {
      trigger: "simulation",
      taskStage: "simulation",
      diagnostics: [{ code: "simulation_error", severity: "error", message: "Sales: Unknown variable “Demand” at time 0.", nodeIds: [], linkIds: [] }],
    },
    expect: { kind: "simulation", mustMention: ["sales", "demand"] },
  },
  {
    id: "c2_prediction",
    title: "Complete SFD: was my prediction right",
    fixture: "sfd_complete",
    request: ask("was my prediction right?", { learnerPrediction: "Inventory will settle at 200", taskStage: "simulation", simulationRuns: [run("r1", "Baseline", 0, { start: 100, end: 198, peak: 204 })] }),
    expect: { kind: "step", mustMention: ["settle", "target", "200", "overshoot", "prediction"] },
  },
];

export function selectScenarios(filter?: string) {
  const needle = filter?.trim();
  return needle ? SCENARIOS.filter((scenario) => scenario.id.includes(needle)) : SCENARIOS;
}
