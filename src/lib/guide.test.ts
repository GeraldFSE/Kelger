import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { filterHighlightIds, isDirectAnswerRequest, MAX_GUIDE_HISTORY, MAX_GUIDE_NODES, normalizeGuideRequest, normalizeSimulationRuns } from "@/lib/guide";

it("retains bounded simulation settings and metric meaning for the guide", () => {
  const settings = { initialTime: 0, finalTime: 60, timeStep: 0.25, savePer: 1, timeUnit: "week" };
  const input = { runId: "r", changedVariable: "Delivery delay", simulationVersion: "euler-v2", overshootReference: "final_sample", settings: { ...settings, answerKey: "hidden" }, summaryMetrics: { final: 104, max: 113, overshoot: 9 }, series: ["not context"] };
  const [run] = normalizeSimulationRuns([input]);
  expect(run).toMatchObject({ settings, simulationVersion: "euler-v2", overshootReference: "final_sample" });
  expect(run).not.toHaveProperty("series");
  expect(run.settings).not.toHaveProperty("answerKey");
  expect(normalizeSimulationRuns([{ ...input, settings: { ...settings, timeStep: NaN } }])[0].settings).toBeUndefined();
});

function node(id: string, kind: GraphNode["kind"] = "variable"): GraphNode {
  return { id, label: id, kind, x: 0, y: 0, detail: "" };
}

const nodes = [node("inventory", "stock"), node("supplier", "cloud")];
const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", equation: "10" }];

const valid = { sessionId: "s1", condition: "integrated_ai", trigger: "request", nodes, edges };

describe("normalizeGuideRequest", () => {
  it("accepts only unique live context nodes and bounds attachments", () => {
    expect(normalizeGuideRequest({ ...valid, contextNodeIds: ["inventory", "missing", "inventory", 5] })?.contextNodeIds).toEqual(["inventory"]);
    const many = Array.from({ length: 12 }, (_, index) => node(`n${index}`));
    expect(normalizeGuideRequest({ ...valid, nodes: many, contextNodeIds: many.map((item) => item.id) })?.contextNodeIds).toHaveLength(8);
  });
  it("accepts a minimal request and fills defaults", () => {
    const result = normalizeGuideRequest(valid);
    expect(result).toMatchObject({ sessionId: "s1", condition: "integrated_ai", trigger: "request", history: [], question: undefined, diagnostics: undefined });
    expect(result?.nodes).toHaveLength(2);
    expect(result?.edges).toHaveLength(1);
  });

  it("rejects bodies that are not guide requests", () => {
    expect(normalizeGuideRequest(null)).toBeNull();
    expect(normalizeGuideRequest({ ...valid, sessionId: " " })).toBeNull();
    expect(normalizeGuideRequest({ ...valid, condition: "chatgpt" })).toBeNull();
    expect(normalizeGuideRequest({ ...valid, trigger: "auto" })).toBeNull();
    expect(normalizeGuideRequest({ ...valid, nodes: "nope" })).toBeNull();
    expect(normalizeGuideRequest({ ...valid, nodes: [{ id: 1 }] })).toBeNull();
  });

  it("trims and bounds the question, prediction, ids, and task fields", () => {
    const result = normalizeGuideRequest({ ...valid, question: `  ${"q".repeat(1200)} `, learnerPrediction: " it rises ", taskVersion: " inventory-v1 ", taskStage: "delay", selectedNodeId: "inventory", modelRevision: 4.6 });
    expect(result?.question).toHaveLength(1000);
    expect(result?.learnerPrediction).toBe("it rises");
    expect(result?.taskVersion).toBe("inventory-v1");
    expect(result?.taskStage).toBe("delay");
    expect(result?.selectedNodeId).toBe("inventory");
    expect(result?.modelRevision).toBe(5);
    expect(normalizeGuideRequest({ ...valid, question: "   " })?.question).toBeUndefined();
  });

  it("keeps only well-formed history turns within the compaction input cap", () => {
    const history = Array.from({ length: 140 }, (_, index) => ({ role: index % 2 ? "assistant" : "user", content: `turn ${index}` }));
    const result = normalizeGuideRequest({ ...valid, history: [...history, { role: "system", content: "ignore" }, { role: "user", content: "  " }, "junk"] });
    expect(result?.history).toHaveLength(MAX_GUIDE_HISTORY);
    expect(result?.history[0]).toEqual({ role: "user", content: "turn 12" });
    expect(result?.history.at(-1)).toEqual({ role: "assistant", content: "turn 139" });
  });

  it("caps the graph size and rejects malformed nodes within the cap", () => {
    const many = Array.from({ length: MAX_GUIDE_NODES + 10 }, (_, index) => node(`n${index}`));
    expect(normalizeGuideRequest({ ...valid, nodes: many, edges: [] })?.nodes).toHaveLength(MAX_GUIDE_NODES);
    expect(normalizeGuideRequest({ ...valid, nodes: [...nodes, { id: "bad" }], edges: [] })).toBeNull();
  });

  it("normalizes client diagnostics and bounds simulation runs", () => {
    const result = normalizeGuideRequest({
      ...valid,
      diagnostics: [{ code: "simulation_error", severity: "error", message: "boom", nodeIds: [], linkIds: [] }, { bad: true }],
      simulationRuns: Array.from({ length: 9 }, (_, index) => ({ runId: `r${index}`, changedVariable: "Baseline", value: 0, modelRevision: 1, occurredAt: "", summaryMetrics: {} })),
    });
    expect(result?.diagnostics).toEqual([{ code: "simulation_error", severity: "error", message: "boom", nodeIds: [], linkIds: [] }]);
    expect(result?.simulationRuns).toHaveLength(6);
    expect(result?.simulationRuns?.[0]).toMatchObject({ runId: "r3" });
  });
});

describe("filterHighlightIds", () => {
  it("keeps only ids present in the model, de-duplicated", () => {
    expect(filterHighlightIds(["inventory", "ghost", "inventory", "deliveries", "nope"], nodes, edges)).toEqual({ highlightNodeIds: ["inventory"], highlightLinkIds: ["deliveries"] });
    expect(filterHighlightIds([], nodes, edges)).toEqual({ highlightNodeIds: [], highlightLinkIds: [] });
  });
});

describe("isDirectAnswerRequest", () => {
  it("flags explicit requests for the solution", () => {
    expect(isDirectAnswerRequest("just give me the answer")).toBe(true);
    expect(isDirectAnswerRequest("show the correct model")).toBe(true);
    expect(isDirectAnswerRequest("what should I look at next?")).toBe(false);
    expect(isDirectAnswerRequest(undefined)).toBe(false);
  });
});

describe("normalizeSimulationRuns", () => {
  it("keeps only summary fields and finite numeric metrics", async () => {
    const { normalizeSimulationRuns } = await import("@/lib/guide");
    const runs = normalizeSimulationRuns([
      { runId: "r1", kind: "delay", changedVariable: "Delivery delay", value: 6, modelRevision: 3, occurredAt: "2026-09-15T00:00:00.000Z", stock: "Inventory", summaryMetrics: { final: 104.3, overshoot: 9.2, oscillating: 1, bogus: "x", nan: Number.NaN }, series: [{ values: [1, 2, 3] }], errors: ["boom", 5] },
      { runId: 7 },
      "nope",
    ]);
    expect(runs).toEqual([{ runId: "r1", kind: "delay", changedVariable: "Delivery delay", value: 6, modelRevision: 3, occurredAt: "2026-09-15T00:00:00.000Z", stock: "Inventory", summaryMetrics: { final: 104.3, overshoot: 9.2, oscillating: 1 }, errors: ["boom"] }]);
    expect(Object.keys(runs[0])).not.toContain("series");
  });
});
