import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { buildGuidancePrompt, parseGuidanceReply, scopeHighlights } from "@/lib/guidance-prompts";
import { chooseIntervention, type InterventionRequest } from "@/lib/intervention";

function node(id: string, label: string, kind: GraphNode["kind"], extra: Partial<GraphNode> = {}): GraphNode {
  return { id, label, kind, x: 0, y: 0, detail: "", ...extra };
}

const nodes = [node("inventory", "Inventory", "stock"), node("supplier", "Supplier", "cloud"), node("demand", "Demand", "variable", { value: "10" })];
const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries" }];

function request(overrides: Partial<InterventionRequest> = {}): InterventionRequest {
  return { sessionId: "s1", condition: "integrated_ai", trigger: "request", nodes, edges, ...overrides };
}

describe("buildGuidancePrompt", () => {
  it("frames a next_step with the target label, allowed IDs, and rung examples", () => {
    const input = request({ history: [], recentChanges: [{ operationType: "node/add", nodeIds: ["demand"] }] });
    const decision = chooseIntervention(input);
    const { system, user } = buildGuidancePrompt(input, decision, []);

    expect(decision.action).toBe("next_step");
    expect(system).toContain("Rung: NEXT STEP");
    expect(system).toContain('"label":"Inventory"');
    expect(system).toContain('"nodes":["inventory","supplier"]');
    expect(system).toContain("Example 1.");
    expect(system).not.toContain("previous reply was rejected");
    const context = JSON.parse(user) as { recentChanges: unknown[]; nodes: unknown[]; learnerQuestion: null };
    expect(context.recentChanges).toHaveLength(1);
    expect(context.nodes).toHaveLength(3);
  });

  it("states the learner's actual situation from the focus finding", () => {
    const diagnostics = [{ code: "flow_missing_equation" as const, severity: "error" as const, message: "Deliveries needs a rate equation.", nodeIds: [], linkIds: ["deliveries"] }];
    const input = request({ diagnostics });
    const { system } = buildGuidancePrompt(input, chooseIntervention(input), diagnostics);
    expect(system).toContain("This learner's actual situation (error): Deliveries needs a rate equation.");
  });

  it("falls back to a behaviour check when nothing is wrong", () => {
    const input = request({ diagnostics: [] });
    const { system } = buildGuidancePrompt(input, chooseIntervention(input), []);
    expect(system).toContain("No structural issue was detected");
  });

  it("adds the rejection reason on a strict retry", () => {
    const input = request();
    const { system } = buildGuidancePrompt(input, chooseIntervention(input), [], { strictReason: "do not write out an equation" });
    expect(system).toContain("rejected because: do not write out an equation");
  });

  it("gives explanations no targets and no allowed highlights", () => {
    const input = request({ question: "What is a stock?" });
    const decision = chooseIntervention(input);
    const { system } = buildGuidancePrompt(input, decision, []);
    expect(system).toContain("Rung: EXPLANATION");
    expect(system).toContain('Allowed highlight IDs (the only IDs you may return): {"nodes":[],"links":[]}');
  });
});

describe("parseGuidanceReply", () => {
  it("parses plain JSON, fenced JSON, and JSON inside prose", () => {
    const reply = { message: "Look at Inventory.", highlightNodeIds: ["inventory"], highlightLinkIds: [] };
    expect(parseGuidanceReply(JSON.stringify(reply))).toEqual(reply);
    expect(parseGuidanceReply("```json\n" + JSON.stringify(reply) + "\n```")).toEqual(reply);
    expect(parseGuidanceReply("Sure: " + JSON.stringify(reply) + " Hope that helps")).toEqual(reply);
  });

  it("rejects replies without a message and drops non-string IDs", () => {
    expect(parseGuidanceReply("{\"highlightNodeIds\":[]}")).toBeNull();
    expect(parseGuidanceReply("not json")).toBeNull();
    expect(parseGuidanceReply("{\"message\":\"x\",\"highlightNodeIds\":[1,\" a \",\"\"]}")).toEqual({ message: "x", highlightNodeIds: ["a"], highlightLinkIds: [] });
  });
});

describe("scopeHighlights", () => {
  it("keeps only allowed IDs and falls back to the targets", () => {
    const decision = chooseIntervention(request());
    expect(scopeHighlights({ message: "m", highlightNodeIds: ["supplier", "ghost"], highlightLinkIds: ["deliveries", "nope"] }, decision)).toEqual({ highlightNodeIds: ["supplier"], highlightLinkIds: ["deliveries"] });
    expect(scopeHighlights({ message: "m", highlightNodeIds: ["ghost"], highlightLinkIds: [] }, decision)).toEqual({ highlightNodeIds: ["inventory"], highlightLinkIds: [] });
  });
});
