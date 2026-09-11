import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { chooseIntervention, normalizeInterventionRequest, safeTargetIds, type InterventionRequest } from "@/lib/intervention";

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
    expect(decision.action).toBe("targeted_hint");
    expect(decision.targetNodeIds).toEqual(["inventory"]);
  });

  it("adds the learner's selection ahead of the diagnosed target", () => {
    const decision = chooseIntervention(request({ selectedNodeId: "supplier" }));
    expect(decision.targetNodeIds).toEqual(["supplier", "inventory"]);
  });

  it("falls back to the first node when diagnostics carry no IDs", () => {
    const decision = chooseIntervention(request({ diagnostics: [{ code: "simulation_error", severity: "error", message: "x", nodeIds: [], linkIds: [] }] }));
    expect(decision.targetNodeIds).toEqual(["inventory"]);
  });

  it("uses link IDs when a diagnostic points at an arrow", () => {
    const decision = chooseIntervention(request({ diagnostics: [{ code: "flow_missing_equation", severity: "error", message: "x", nodeIds: [], linkIds: ["deliveries"] }] }));
    expect(decision.targetLinkIds).toEqual(["deliveries"]);
  });

  it("observes for non-integrated conditions", () => {
    expect(chooseIntervention(request({ condition: "no_ai" })).action).toBe("observe");
  });
});

describe("normalizeInterventionRequest", () => {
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
