import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import type { GuideRequest } from "@/lib/guide";
import { buildGuideMessages, GUIDE_RESPONSE_SCHEMA, GUIDE_SYSTEM_PROMPT, guideContext, modelSummary, NEXT_STEP_PROMPT, parseGuideReply } from "@/lib/guide-prompt";
import type { Diagnostic } from "@/lib/model-diagnostics";

function node(id: string, label: string, kind: GraphNode["kind"], extra: Partial<GraphNode> = {}): GraphNode {
  return { id, label, kind, x: 10, y: 20, detail: "what accumulates here", ...extra };
}

const nodes = [node("inventory", "Inventory", "stock", { initialValue: 100 }), node("supplier", "Supplier", "cloud")];
const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", equation: "10", connectionStyle: "bezier" }];
const diagnostics: Diagnostic[] = [{ code: "stock_no_flows", severity: "warning", message: "Inventory has no outflow.", nodeIds: ["inventory"], linkIds: [] }];

function request(overrides: Partial<GuideRequest> = {}): GuideRequest {
  return { sessionId: "s1", condition: "integrated_ai", trigger: "request", history: [], nodes, edges, ...overrides };
}

describe("buildGuideMessages", () => {
  it("keeps attached nodes in the bounded model context", () => {
    const many = Array.from({ length: 100 }, (_, index) => node(`n${index}`, `Node ${index}`, "variable"));
    const context = guideContext(request({ nodes: many, contextNodeIds: ["n99", "deleted"] }), []);
    expect(context.contextNodeIds).toEqual(["n99"]);
    expect(context.nodes[0].id).toBe("n99");
    expect(context.nodes).toHaveLength(80);
  });
  it("orders system, history, then the current user message", () => {
    const history = [{ role: "user" as const, content: "what next?" }, { role: "assistant" as const, content: "Look at Inventory." }];
    const messages = buildGuideMessages(request({ question: "and now?", history }), diagnostics);
    expect(messages.map((message) => message.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(messages[0].content).toBe(GUIDE_SYSTEM_PROMPT);
    expect(messages[1]).toEqual(history[0]);
    expect(messages[2]).toEqual(history[1]);
    expect(messages[3].content).toContain("Question: and now?");
  });

  it("uses the next-step prompt when no question is given and a simulation prompt after a run", () => {
    expect(buildGuideMessages(request(), []).at(-1)?.content).toContain(`Question: ${NEXT_STEP_PROMPT}`);
    expect(buildGuideMessages(request({ trigger: "simulation" }), []).at(-1)?.content).toContain("ran a simulation");
  });

  it("embeds the model as JSON with ids, equations, notes, and diagnostics but no layout", () => {
    const user = buildGuideMessages(request({ learnerPrediction: "it overshoots", selectedNodeId: "inventory", modelRevision: 3 }), diagnostics).at(-1)!.content;
    const json = JSON.parse(user.slice(user.indexOf("{"))) as ReturnType<typeof guideContext>;
    expect(json.nodes).toEqual([
      { id: "inventory", label: "Inventory", kind: "stock", initialValue: 100, note: "what accumulates here" },
      { id: "supplier", label: "Supplier", kind: "cloud", note: "what accumulates here" },
    ]);
    expect(json.links[0]).toMatchObject({ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", equation: "10" });
    expect(json.diagnostics).toEqual([{ code: "stock_no_flows", severity: "warning", message: "Inventory has no outflow.", nodeIds: ["inventory"] }]);
    expect(json).toMatchObject({ learnerPrediction: "it overshoots", selectedNodeId: "inventory", modelRevision: 3, shape: "1 stock, 1 cloud, 1 flow, no closed loop" });
    expect(user).not.toContain("connectionStyle");
    expect(user).not.toContain('"x":');
  });

  it("shortens long notes and drops the placeholder note text", () => {
    const long = "a".repeat(120);
    const context = guideContext(request({ nodes: [node("a", "A", "variable", { detail: long }), node("b", "B", "variable", { detail: "Describe the role this variable plays in the system." }), node("c", "C", "variable", { detail: "  " })] }), []);
    expect(context.nodes[0].note).toHaveLength(80);
    expect(context.nodes[0].note?.endsWith("…")).toBe(true);
    expect(context.nodes[1].note).toBeUndefined();
    expect(context.nodes[2].note).toBeUndefined();
  });

  it("summarises the model's shape including whether a loop is closed", () => {
    const a = node("a", "A", "variable");
    const b = node("b", "B", "variable");
    expect(modelSummary([a, b], [{ id: "ab", from: "a", to: "b" }])).toBe("2 variables, 1 causal link, no closed loop");
    expect(modelSummary([a, b], [{ id: "ab", from: "a", to: "b" }, { id: "ba", from: "b", to: "a" }])).toBe("2 variables, 2 causal links, at least one closed loop");
  });

  it("tells the model to use its own words, offers a second finding, and quotes its previous reply on follow-ups", () => {
    const two: Diagnostic[] = [...diagnostics, { code: "task:missing_delay", severity: "warning", message: "No delay yet.", nodeIds: [], linkIds: [] }];
    const history = [{ role: "user" as const, content: "next?" }, { role: "assistant" as const, content: "Look at {Inventory} and its outflow." }];
    const user = buildGuideMessages(request({ question: "ok and now?", history }), two).at(-1)!.content;
    expect(user).toContain("do not repeat the finding's wording");
    expect(user).toContain("A second finding, if the question is closer to it: No delay yet.");
    expect(user).toContain('Your previous reply was: "Look at Inventory and its outflow." Say something different');
    // The JSON block must still be the first "{" in the message.
    expect(user.indexOf("{")).toBe(user.indexOf('{"diagramMode"'));
    const first = buildGuideMessages(request(), diagnostics).at(-1)!.content;
    expect(first).not.toContain("Your previous reply was");
    expect(first).not.toContain("A second finding");
  });

  it("asks for a prediction comparison only when a prediction and a run are both present", () => {
    const run = [{ runId: "r1", changedVariable: "Baseline", value: 0, modelRevision: 1, occurredAt: "", summaryMetrics: {} }];
    expect(buildGuideMessages(request({ learnerPrediction: "it settles", simulationRuns: run }), diagnostics).at(-1)!.content).toContain("Compare the most recent run with the learner's prediction");
    expect(buildGuideMessages(request({ learnerPrediction: "it settles" }), diagnostics).at(-1)!.content).not.toContain("Compare the most recent run");
  });

  it("omits absent fields and empty lists so the prompt stays short", () => {
    const user = buildGuideMessages(request(), []).at(-1)!.content;
    const json = user.slice(user.indexOf("{"));
    expect(json).not.toContain("null");
    expect(json).not.toContain('"diagnostics"');
    expect(json).not.toContain('"simulationRuns"');
    expect(json).not.toContain('"units"');
    expect(json).toContain('"nodes":[');
    expect(json).toContain('"links":[');
  });

  it("sends only the top three diagnostics", () => {
    const many: Diagnostic[] = Array.from({ length: 6 }, (_, index) => ({ code: `d${index}` as Diagnostic["code"], severity: "warning" as const, message: `Finding ${index}.`, nodeIds: [], linkIds: [] }));
    const context = guideContext(request(), many);
    expect(context.diagnostics?.map((diagnostic) => diagnostic.code)).toEqual(["d0", "d1", "d2"]);
    expect(buildGuideMessages(request(), many).at(-1)!.content).toContain("Most important finding right now: Finding 0.");
  });

  it("bounds the graph and simulation runs in the context", () => {
    const many = Array.from({ length: 100 }, (_, index) => node(`n${index}`, `N${index}`, "variable"));
    const runs = Array.from({ length: 10 }, (_, index) => ({ runId: `r${index}`, changedVariable: "Baseline", value: 0, modelRevision: 1, occurredAt: "", summaryMetrics: {} }));
    const context = guideContext(request({ nodes: many, edges: [], simulationRuns: runs }), []);
    expect(context.nodes).toHaveLength(80);
    expect(context.simulationRuns).toHaveLength(6);
  });

  it("tells the model which diagram mode the learner is in", () => {
    const warning: Diagnostic = { code: "task:cld_missing_loop", severity: "warning", message: "No loop yet.", nodeIds: [], linkIds: [] };
    const cld = buildGuideMessages(request({ nodes: [node("a", "Demand", "variable"), node("b", "Orders", "variable")], edges: [] }), [warning]).at(-1)!.content;
    expect(cld).toContain("Diagram mode: CLD");
    expect(cld).toContain("Do not tell them to add stocks or flows");
    expect(cld).toContain("Most important finding right now: No loop yet.");
    expect(cld).toContain('"diagramMode":"cld"');
    const sfd = buildGuideMessages(request(), diagnostics).at(-1)!.content;
    expect(sfd).toContain("Diagram mode: SFD");
  });

  it("states whether anything is wrong so a clean model is not told it is missing something", () => {
    const clean = buildGuideMessages(request(), [{ code: "task:cld_ready_for_sfd", severity: "info", message: "The loop is complete.", nodeIds: [], linkIds: [] }]).at(-1)!.content;
    expect(clean).toContain("found nothing missing or wrong");
    expect(clean).toContain("Suggested next step from the editor, to relay in your own words: The loop is complete.");
    expect(clean).not.toContain("Diagram mode:");
    const flawed = buildGuideMessages(request(), diagnostics).at(-1)!.content;
    expect(flawed).toContain("Diagram mode: SFD");
    expect(flawed).toContain("Most important finding right now: Inventory has no outflow.");
  });

  it("keeps the system prompt on the one-step, no-answer rules", () => {
    expect(GUIDE_SYSTEM_PROMPT).toContain("one useful step at a time");
    expect(GUIDE_SYSTEM_PROMPT).toContain("do not give the exact equation");
    expect(GUIDE_SYSTEM_PROMPT).toContain("Reply with JSON only");
    expect(GUIDE_SYSTEM_PROMPT).toContain("CLD is a causal loop diagram");
    expect(GUIDE_SYSTEM_PROMPT).toContain("balancing loop counteracts change");
    expect(GUIDE_SYSTEM_PROMPT).toContain("Refer to elements by their exact label");
    expect(GUIDE_SYSTEM_PROMPT).toContain("end with one concrete question");
    // The concept-question rule must come before the step rule so small models weight it.
    expect(GUIDE_SYSTEM_PROMPT.indexOf("asks what something is")).toBeLessThan(GUIDE_SYSTEM_PROMPT.indexOf("one useful step at a time"));
    expect(GUIDE_RESPONSE_SCHEMA.required).toEqual(["message", "highlightNodeIds", "highlightLinkIds"]);
  });
});

describe("parseGuideReply", () => {
  it("parses plain, fenced, and prose-wrapped JSON", () => {
    const reply = { message: "Look at Inventory.", highlightNodeIds: ["inventory"], highlightLinkIds: [] };
    expect(parseGuideReply(JSON.stringify(reply))).toEqual(reply);
    expect(parseGuideReply("```json\n" + JSON.stringify(reply) + "\n```")).toEqual(reply);
    expect(parseGuideReply("Sure! " + JSON.stringify(reply) + " Hope that helps.")).toEqual(reply);
  });

  it("returns null without a message and drops non-string ids", () => {
    expect(parseGuideReply("{\"highlightNodeIds\":[]}")).toBeNull();
    expect(parseGuideReply("plain text answer")).toBeNull();
    expect(parseGuideReply("{\"message\":\"x\",\"highlightNodeIds\":[1,\" a \",\"\"],\"highlightLinkIds\":null}")).toEqual({ message: "x", highlightNodeIds: ["a"], highlightLinkIds: [] });
  });
});
