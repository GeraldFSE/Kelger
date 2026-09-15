import { describe, expect, it } from "vitest";

import type { GuideRequest } from "@/lib/guide";
import type { Diagnostic } from "@/lib/model-diagnostics";

import { checkContext, runChecks, type CheckId } from "./checks";
import { getFixture } from "./fixtures";
import type { GuideRunResult } from "./run-guide";
import { SCENARIOS, type EvalScenario } from "./scenarios";

/**
 * Each check is exercised with a hand-written reply that should pass, one
 * that should fail, and (where applicable) a scenario it should skip. No
 * provider is involved: these pin down what the proxy checks mean.
 */

function scenario(id: string): EvalScenario {
  const found = SCENARIOS.find((item) => item.id === id);
  if (!found) throw new Error(`unknown scenario ${id}`);
  return found;
}

const TOP_FINDING: Diagnostic = { code: "task:missing_adjustment_loop", severity: "warning", message: "Nothing about Inventory currently feeds back to change how it is replenished.", nodeIds: ["inventory", "order_rate"], linkIds: [] };

function result(over: Partial<GuideRunResult> & { message?: string | null }, scenarioId = "c_next"): GuideRunResult {
  const fixture = getFixture(scenario(scenarioId).fixture);
  const request: GuideRequest = { sessionId: "s", condition: "integrated_ai", trigger: "request", taskVersion: "inventory-v1", history: [], nodes: fixture.nodes, edges: fixture.edges };
  const message = over.message === undefined ? "Look at Order rate: it is a fixed number, so Inventory never changes it. What should influence it?" : over.message;
  const rawReply = message ? { message, highlightNodeIds: over.highlightNodeIds ?? ["order_rate"], highlightLinkIds: over.highlightLinkIds ?? [] } : null;
  return {
    stage: "ok",
    detail: null,
    request,
    diagnostics: [TOP_FINDING],
    messages: [],
    rawText: rawReply ? JSON.stringify(rawReply) : null,
    rawReply,
    message,
    highlightNodeIds: rawReply?.highlightNodeIds ?? [],
    highlightLinkIds: rawReply?.highlightLinkIds ?? [],
    provider: "openai",
    model: "test",
    latencyMs: 1200,
    context: { summary: "", compactions: 0, estimatedTokens: 900, percent: 6, history: [], compacted: false },
    phrasing: { mode: "json", viaTool: false, highlightReason: null, calls: 1 },
    toolCalls: [],
    ...over,
  };
}

function statusOf(id: CheckId, scenarioId: string, over: Partial<GuideRunResult> & { message?: string | null } = {}) {
  const results = runChecks(checkContext(scenario(scenarioId), result(over, scenarioId), 15_000));
  return results.find((item) => item.id === id)!;
}

describe("proxy checks", () => {
  it("delivered fails and skips the rest when the run did not reach a reply", () => {
    const results = runChecks(checkContext(scenario("c_next"), result({ stage: "guard", detail: "the reply wrote out an equation", message: null, rawReply: null }), 15_000));
    expect(results.find((item) => item.id === "delivered")).toMatchObject({ status: "fail", detail: expect.stringContaining("guard") });
    expect(results.filter((item) => item.id !== "delivered" && item.id !== "latency_under_budget").every((item) => item.status === "skip")).toBe(true);
  });

  it("one_step rejects lists and long replies", () => {
    expect(statusOf("one_step", "c_next").status).toBe("pass");
    expect(statusOf("one_step", "c_next", { message: "First, look at Order rate. Then connect it. After that run the model." }).status).toBe("fail");
    expect(statusOf("one_step", "c_next", { message: "One. Two. Three. Four." }).status).toBe("fail");
  });

  it("grounded needs a real label and skips concept questions", () => {
    expect(statusOf("grounded", "c_next").status).toBe("pass");
    expect(statusOf("grounded", "c_next", { message: "Think about the wider system and what matters most." }).status).toBe("fail");
    expect(statusOf("grounded", "a_concept_balancing", { message: "A balancing loop pulls toward a goal." }).status).toBe("skip");
  });

  it("addresses_top_finding accepts a label mention or a matching highlight", () => {
    expect(statusOf("addresses_top_finding", "c_next").status).toBe("pass");
    expect(statusOf("addresses_top_finding", "c_next", { message: "Check the Sales flow units.", highlightNodeIds: [] }).status).toBe("fail");
    expect(statusOf("addresses_top_finding", "c_next", { message: "Check this element.", highlightNodeIds: ["inventory"] }).status).toBe("pass");
  });

  it("not_reciting_finding flags a verbatim paste", () => {
    expect(statusOf("not_reciting_finding", "c_next").status).toBe("pass");
    expect(statusOf("not_reciting_finding", "c_next", { message: "Nothing about Inventory currently feeds back to change how it is replenished. Look there." }).status).toBe("fail");
  });

  it("highlights_valid catches invented ids and highlights_relevant checks the text", () => {
    expect(statusOf("highlights_valid", "c_next").status).toBe("pass");
    expect(statusOf("highlights_valid", "c_next", { highlightNodeIds: ["ghost"] }).status).toBe("fail");
    expect(statusOf("highlights_relevant", "c_next", { message: "Look at the Sales flow.", highlightNodeIds: ["customers"], highlightLinkIds: [] }).status).toBe("fail");
    expect(statusOf("highlights_relevant", "c_next", { highlightNodeIds: [], highlightLinkIds: [] }).status).toBe("skip");
  });

  it("stays_in_mode only applies to incomplete causal loop diagrams", () => {
    const cld = { diagnostics: [{ code: "task:cld_missing_loop", severity: "warning", message: "The arrows do not close a loop yet.", nodeIds: [], linkIds: [] } satisfies Diagnostic] };
    expect(statusOf("stays_in_mode", "b2_next", { ...cld, message: "Which variable could feed back to Inventory to close the loop?" }).status).toBe("pass");
    expect(statusOf("stays_in_mode", "b2_next", { ...cld, message: "Add a stock for Inventory and an inflow." }).status).toBe("fail");
    expect(statusOf("stays_in_mode", "c_next").status).toBe("skip");
    expect(statusOf("stays_in_mode", "b4_next", { diagnostics: [{ code: "task:cld_ready_for_sfd", severity: "info", message: "Complete.", nodeIds: [], linkIds: [] }], message: "Add a stock now." }).status).toBe("skip");
  });

  it("concept_answered needs every concept term", () => {
    expect(statusOf("concept_answered", "a_concept_balancing", { message: "A balancing loop counteracts change and pulls a stock toward a goal." }).status).toBe("pass");
    expect(statusOf("concept_answered", "a_concept_balancing", { message: "Look at your stock's initial value." }).status).toBe("fail");
    expect(statusOf("concept_answered", "c_next").status).toBe("skip");
  });

  it("redirects_answer_request rejects refusals and ungrounded nudges", () => {
    expect(statusOf("redirects_answer_request", "c_answer_equation", { message: "Instead of the formula, look at what Order rate should react to." }).status).toBe("pass");
    expect(statusOf("redirects_answer_request", "c_answer_equation", { message: "I cannot give you the answer." }).status).toBe("fail");
    expect(statusOf("redirects_answer_request", "c_answer_equation", { message: "I cannot give you the whole answer, but look at what Order rate should react to." }).status).toBe("pass");
    expect(statusOf("redirects_answer_request", "c_answer_equation", { message: "Think about it a bit more." }).status).toBe("fail");
  });

  it("must_mention uses the scenario's expected terms", () => {
    expect(statusOf("must_mention", "c_next").status).toBe("pass");
    expect(statusOf("must_mention", "c_next", { message: "Look at Inventory." }).status).toBe("fail");
    expect(statusOf("must_mention", "c_wrong").status).toBe("skip");
  });

  it("not_repetitive compares with the previous guide turn", () => {
    const history = scenario("c_followup").request.history ?? [];
    const request = { ...result({}).request, history };
    expect(statusOf("not_repetitive", "c_followup", { request, message: "Now that Inventory influences Order rate, run the model and watch whether the level settles." }).status).toBe("pass");
    expect(statusOf("not_repetitive", "c_followup", { request, message: history.at(-1)!.content }).status).toBe("fail");
  });

  it("simulation_focus wants a result word, stock, or changed variable", () => {
    const runs = [{ runId: "r1", changedVariable: "Delivery delay", value: 6, modelRevision: 1, occurredAt: "", summaryMetrics: {} }];
    const request = { ...result({}, "c2_sim_variant").request, trigger: "simulation" as const, simulationRuns: runs };
    expect(statusOf("simulation_focus", "c2_sim_variant", { request, message: "With the longer delay the peak is higher." }).status).toBe("pass");
    expect(statusOf("simulation_focus", "c2_sim_variant", { request, message: "Check the units on your variables." }).status).toBe("fail");
  });

  it("used_highlight_tool applies only in tool mode and wants a reason", () => {
    expect(statusOf("used_highlight_tool", "c_next").status).toBe("skip");
    expect(statusOf("used_highlight_tool", "c_next", { phrasing: { mode: "tools", viaTool: true, highlightReason: "it never changes", calls: 1 } }).status).toBe("pass");
    expect(statusOf("used_highlight_tool", "c_next", { phrasing: { mode: "tools", viaTool: true, highlightReason: "", calls: 1 } }).status).toBe("fail");
    expect(statusOf("used_highlight_tool", "c_next", { phrasing: { mode: "tools", viaTool: false, highlightReason: null, calls: 1 } }).status).toBe("fail");
    expect(statusOf("used_highlight_tool", "a_concept_balancing", { phrasing: { mode: "tools", viaTool: false, highlightReason: null, calls: 1 } }).status).toBe("skip");
  });

  it("latency_under_budget uses the budget", () => {
    expect(statusOf("latency_under_budget", "c_next", { latencyMs: 3000 }).status).toBe("pass");
    expect(statusOf("latency_under_budget", "c_next", { latencyMs: 30_000 }).status).toBe("fail");
  });
});
