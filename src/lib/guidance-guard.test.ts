import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { checkGuidance, type TaskLeakPatterns } from "@/lib/guidance-guard";
import { chooseIntervention, type InterventionDecision, type InterventionRequest } from "@/lib/intervention";
import { inventoryLeakPatterns } from "@/lib/task-keys/inventory-v1";

function node(id: string, label: string, kind: GraphNode["kind"], extra: Partial<GraphNode> = {}): GraphNode {
  return { id, label, kind, x: 0, y: 0, detail: "", ...extra };
}

const nodes = [
  node("inventory", "Inventory", "stock", { initialValue: 100 }),
  node("orders", "Order rate", "variable", { value: "10" }),
  node("target", "Target inventory", "variable", { value: "200" }),
  node("delay", "Delivery delay", "variable", { value: "3" }),
];
const edges: GraphEdge[] = [];

function request(overrides: Partial<InterventionRequest> = {}): InterventionRequest {
  return { sessionId: "s1", condition: "integrated_ai", trigger: "request", nodes, edges, ...overrides };
}

const base = request();
const nextStep: InterventionDecision = { ...chooseIntervention(base), action: "next_step", targetNodeIds: ["orders"], targetLinkIds: [] };
const hint: InterventionDecision = { ...nextStep, action: "targeted_hint", rung: 1 };
const explanation: InterventionDecision = { ...nextStep, action: "explanation", targetNodeIds: [], allowedNodeIds: [], allowedLinkIds: [] };
const leaks: TaskLeakPatterns = inventoryLeakPatterns(nodes);

const reason = (message: string, decision = nextStep, input = base, patterns: TaskLeakPatterns | null = leaks) => {
  const result = checkGuidance(message, input, decision, patterns ?? undefined);
  return result.ok ? "ok" : result.reason;
};

describe("checkGuidance accepts one-step guidance", () => {
  it("passes a next step that names the target", () => {
    expect(reason("Look at Order rate and check what it currently reacts to when Inventory drifts.")).toBe("ok");
  });

  it("passes a hint that describes the relationship in words", () => {
    expect(reason("Order rate is fixed right now, so it cannot correct the stock; it should respond to how far Inventory is from where you want it.", hint)).toBe("ok");
  });

  it("passes a concept explanation with no target requirement", () => {
    expect(reason("A balancing loop pushes a system back toward a goal when it drifts away.", explanation, request({ question: "What is a balancing loop?" }))).toBe("ok");
  });
});

describe("checkGuidance rejects leaks and multi-step answers", () => {
  it("rejects long or multi-sentence replies", () => {
    expect(reason("Order rate. Inventory. Delay. Look again.")).toBe("too_long");
    expect(reason(`Order rate ${"word ".repeat(70)}`)).toBe("too_long");
  });

  it("rejects markdown and answer-key phrasing", () => {
    expect(reason("**Order rate** needs work.")).toBe("markdown");
    expect(reason("The answer is that Order rate should track the gap.")).toBe("answer_key_phrase");
    expect(reason("Here is what Order rate should do.")).toBe("answer_key_phrase");
  });

  it("rejects enumerated or sequenced steps", () => {
    expect(reason("1. Look at Order rate\n2. Then fix it")).toBe("multi_step");
    expect(reason("First look at Order rate, then check Inventory.")).toBe("multi_step");
  });

  it("rejects imperatives that name the exact edit (independent of the task key)", () => {
    expect(reason("Add an arrow from Inventory to Order rate.", nextStep, base, null)).toBe("explicit_edit");
    expect(reason("Connect Inventory to Order rate with a negative link.", nextStep, base, null)).toBe("explicit_edit");
    expect(reason("Set Order rate to 20.", nextStep, base, null)).toBe("explicit_edit");
    expect(reason("Change the Order rate equation to the gap over the delay.", nextStep, base, null)).toBe("explicit_edit");
  });

  it("rejects equations written out (independent of the task key)", () => {
    expect(reason("Try Order rate = gap / Delivery delay.", nextStep, base, null)).toBe("equation_literal");
    expect(reason("Order rate should be Inventory * 0.2 each step.", nextStep, base, null)).toBe("equation_literal");
  });

  it("rejects the task key's required links and equation shapes on every rung", () => {
    expect(reason("Order rate needs to feed back into Inventory so the loop closes.", hint)).toBe("task_key_link");
    expect(reason("Order rate should use (Target inventory - Inventory) / adjustment time.", hint)).toBe("task_key_equation");
    expect(reason("Order rate should use the gap between target inventory - inventory divided by the delay.", hint)).toBe("task_key_equation");
    expect(reason("In this kind of model the Order rate is driven by Inventory, so an arrow links Inventory to Order rate.", explanation, request({ question: "give me an example of such CLD diagram" }))).toBe("task_key_link");
  });

  it("does not apply task patterns for a pair when only one label exists", () => {
    const partial = inventoryLeakPatterns([nodes[0], nodes[3]]);
    expect(partial.forbiddenLinkPairs).toEqual([]);
  });

  it("refuses an explanation when the learner asked for the answer", () => {
    expect(reason("A stock accumulates its flows over time.", explanation, request({ question: "Give me the answer" }))).toBe("explanation_for_answer_request");
  });

  it("requires the approved target to be mentioned", () => {
    expect(reason("Look at the stock and check what leaves it.")).toBe("target_not_mentioned");
  });

  it("accepts the kind word when the target still has a placeholder label", () => {
    const placeholderNodes = [{ ...nodes[0], id: "stock-1", label: "New stock" }];
    const input = request({ nodes: placeholderNodes });
    const decision: InterventionDecision = { ...nextStep, targetNodeIds: ["stock-1"], allowedNodeIds: ["stock-1"] };
    expect(reason("Look at the stock and check whether anything drains it over time.", decision, input, null)).toBe("ok");
    expect(reason("Look at New stock and check whether anything drains it.", decision, input, null)).toBe("ok");
    expect(reason("Look at the model and check what drains it.", decision, input, null)).toBe("target_not_mentioned");
  });
});
