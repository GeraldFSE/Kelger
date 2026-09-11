import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { chooseIntervention, isConceptualQuestion, isGuidanceRequest, normalizeInterventionRequest, repeatCountForTarget, safeTargetIds, type GuidanceHistoryEntry, type InterventionRequest } from "@/lib/intervention";

function node(id: string, kind: GraphNode["kind"], extra: Partial<GraphNode> = {}): GraphNode {
  return { id, label: id, kind, x: 0, y: 0, detail: "", ...extra };
}

const inventory = node("inventory", "stock");
const supplier = node("supplier", "cloud");
const deliveries: GraphEdge = { id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries" };

function request(overrides: Partial<InterventionRequest> = {}): InterventionRequest {
  return { sessionId: "s1", condition: "integrated_ai", trigger: "request", nodes: [inventory, supplier], edges: [deliveries], ...overrides };
}

describe("chooseIntervention target selection", () => {
  it("targets the elements named by the most severe diagnostic", () => {
    const decision = chooseIntervention(request());
    expect(decision.action).toBe("next_step");
    expect(decision.targetNodeIds).toEqual(["inventory"]);
  });

  it("adds the learner's selection ahead of the diagnosed target", () => {
    const decision = chooseIntervention(request({ selectedNodeId: "supplier" }));
    expect(decision.targetNodeIds).toEqual(["supplier", "inventory"]);
  });

  it("keeps a model-level finding as the focus with no targets instead of inventing one", () => {
    const decision = chooseIntervention(request({ diagnostics: [{ code: "task:missing_inventory_stock", severity: "warning", message: "No inventory stock yet.", nodeIds: [], linkIds: [] }] }));
    expect(decision.targetNodeIds).toEqual([]);
    expect(decision.allowedNodeIds).toEqual([]);
    expect(decision.focus).toEqual({ code: "task:missing_inventory_stock", severity: "warning", message: "No inventory stock yet." });
  });

  it("escalates on a repeated model-level finding via its focus code", () => {
    const diagnostics = [{ code: "task:missing_inventory_stock" as const, severity: "warning" as const, message: "No inventory stock yet.", nodeIds: [], linkIds: [] }];
    const first = chooseIntervention(request({ diagnostics }));
    expect(first.action).toBe("next_step");
    const second = chooseIntervention(request({ diagnostics, history: [{ promptType: "next_step", targetNodeIds: [], targetLinkIds: [], focusCode: "task:missing_inventory_stock", revision: 1 }] }));
    expect(second.action).toBe("targeted_hint");
  });

  it("treats example requests as concept questions", () => {
    expect(isConceptualQuestion("give me an example of such CLD diagram")).toBe(true);
    expect(chooseIntervention(request({ question: "can you show an example of a balancing loop" })).action).toBe("explanation");
  });

  it("uses link IDs when a diagnostic points at an arrow", () => {
    const decision = chooseIntervention(request({ diagnostics: [{ code: "flow_missing_equation", severity: "error", message: "x", nodeIds: [], linkIds: ["deliveries"] }] }));
    expect(decision.targetLinkIds).toEqual(["deliveries"]);
  });

  it("observes for non-integrated conditions", () => {
    expect(chooseIntervention(request({ condition: "no_ai" })).action).toBe("observe");
  });
});

function turn(overrides: Partial<GuidanceHistoryEntry> = {}): GuidanceHistoryEntry {
  return { promptType: "next_step", targetNodeIds: ["inventory"], targetLinkIds: [], revision: 3, ...overrides };
}

describe("chooseIntervention ladder", () => {
  it("starts at next_step with rung 0 and an allowed neighbourhood", () => {
    const decision = chooseIntervention(request());
    expect(decision.action).toBe("next_step");
    expect(decision.rung).toBe(0);
    expect(decision.allowedNodeIds).toEqual(["inventory", "supplier"]);
    expect(decision.allowedLinkIds).toEqual(["deliveries"]);
    expect(decision.policyVersion).toBe("local-rules-v2");
  });

  it("escalates to targeted_hint on a repeat request about the same target", () => {
    const decision = chooseIntervention(request({ history: [turn()] }));
    expect(decision.action).toBe("targeted_hint");
    expect(decision.rung).toBe(1);
    expect(decision.reasonCodes).toContain("repeat_request_same_target");
  });

  it("resets when the previous turn addressed a different target", () => {
    const decision = chooseIntervention(request({ history: [turn(), turn({ targetNodeIds: ["supplier"] })] }));
    expect(decision.action).toBe("next_step");
  });

  it("ignores explanation turns when counting repeats", () => {
    const decision = chooseIntervention(request({ history: [turn(), turn({ promptType: "explanation", targetNodeIds: [] })] }));
    expect(decision.action).toBe("targeted_hint");
  });

  it("never escalates a direct answer request", () => {
    const decision = chooseIntervention(request({ question: "just give me the answer", history: [turn(), turn()] }));
    expect(decision.action).toBe("next_step");
    expect(decision.reasonCodes).toContain("direct_answer_request");
  });

  it("holds stronger help until a prediction is written in simulation stages", () => {
    const gated = chooseIntervention(request({ trigger: "simulation", history: [turn()] }));
    expect(gated.action).toBe("next_step");
    expect(gated.reasonCodes).toContain("prediction_required");
    const staged = chooseIntervention(request({ taskStage: "delay", history: [turn()] }));
    expect(staged.action).toBe("next_step");
    const withPrediction = chooseIntervention(request({ trigger: "simulation", learnerPrediction: "Inventory will overshoot", history: [turn()] }));
    expect(withPrediction.action).toBe("targeted_hint");
  });

  it("answers conceptual questions with no targets or allowed highlights", () => {
    const decision = chooseIntervention(request({ question: "What is a balancing loop?" }));
    expect(decision.action).toBe("explanation");
    expect(decision.targetNodeIds).toEqual([]);
    expect(decision.allowedNodeIds).toEqual([]);
  });
});

describe("question classification", () => {
  it("routes requests about the learner's own next move to the guided ladder", () => {
    for (const question of ["what should i do next", "what do i do after i add the stock", "What's wrong with my model?", "how do I connect the delay?", "am I on the right track?", "I'm stuck", "where should we start"]) {
      expect(isGuidanceRequest(question), question).toBe(true);
      expect(isConceptualQuestion(question), question).toBe(false);
      expect(chooseIntervention(request({ question })).action, question).toBe("next_step");
    }
  });

  it("keeps general concept questions on the explanation rung", () => {
    for (const question of ["What is a balancing loop?", "why does a delay cause oscillation", "Explain stocks and flows", "what is the difference between a stock and a flow", "what does polarity mean"]) {
      expect(isConceptualQuestion(question), question).toBe(true);
      expect(chooseIntervention(request({ question })).action, question).toBe("explanation");
    }
  });

  it("treats statements and unclear questions as step requests, not explanations", () => {
    expect(isConceptualQuestion("inventory keeps going up")).toBe(false);
    expect(chooseIntervention(request({ question: "inventory keeps going up" })).action).toBe("next_step");
  });
});

describe("repeatCountForTarget", () => {
  it("counts trailing turns on the same primary target", () => {
    const targets = { nodeIds: ["inventory"], linkIds: [] };
    expect(repeatCountForTarget(undefined, targets)).toBe(0);
    expect(repeatCountForTarget([turn(), turn()], targets)).toBe(2);
    expect(repeatCountForTarget([turn(), turn({ targetNodeIds: ["x"] })], targets)).toBe(0);
    expect(repeatCountForTarget([turn({ targetNodeIds: [], targetLinkIds: ["deliveries"] })], { nodeIds: [], linkIds: ["deliveries"] })).toBe(1);
  });
});

describe("normalizeInterventionRequest", () => {
  it("keeps only well-formed history entries, bounded to the newest twelve", () => {
    const history = Array.from({ length: 15 }, (_, index) => turn({ revision: index }));
    const result = normalizeInterventionRequest({ sessionId: "s1", condition: "integrated_ai", trigger: "request", nodes: [], edges: [], history: [...history, { promptType: "socratic" }, "junk"] });
    expect(result?.history?.length).toBe(12);
    expect(result?.history?.[0].revision).toBe(3);
  });

  it("accepts structured diagnostics and the task version", () => {
    const result = normalizeInterventionRequest({
      sessionId: "s1",
      condition: "integrated_ai",
      trigger: "simulation",
      taskVersion: " inventory-v1 ",
      nodes: [inventory],
      edges: [],
      diagnostics: [{ code: "simulation_error", severity: "error", message: "boom", nodeIds: [], linkIds: [] }, { bad: true }],
    });
    expect(result?.taskVersion).toBe("inventory-v1");
    expect(result?.diagnostics).toEqual([{ code: "simulation_error", severity: "error", message: "boom", nodeIds: [], linkIds: [] }]);
  });
});

describe("safeTargetIds", () => {
  it("drops IDs that are not in the submitted model", () => {
    const decision = { ...chooseIntervention(request()), targetNodeIds: ["inventory", "ghost"], targetLinkIds: ["deliveries", "nope"] };
    expect(safeTargetIds(request(), decision)).toEqual({ targetNodeIds: ["inventory"], targetLinkIds: ["deliveries"] });
  });
});
