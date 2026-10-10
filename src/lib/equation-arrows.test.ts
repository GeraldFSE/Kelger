import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { missingArrowIssues } from "@/lib/equation-arrows";
import { diagnoseModel } from "@/lib/model-diagnostics";
import { runSensitivity2All } from "@/lib/sensitivity";
import { simulate } from "@/lib/simulation";
import { initialOverrides, runSynthesim } from "@/lib/synthesim";
import { parseSessionFile } from "@/lib/session-file";
import { SHADOW_TIME_ID } from "@/lib/shadow-variables";

const thuFlu = parseSessionFile(JSON.parse(readFileSync(fileURLToPath(new URL("../../thu-flu-sfd.json", import.meta.url)), "utf8")));
if (!thuFlu.ok) throw new Error(thuFlu.error);
const policy1 = "policy_1_effect_of_mask_wearing_on_average_contacts";
const noStep = thuFlu.value.nodes.map((node) => (node.id === policy1 ? { ...node, equation: "WITH LOOKUP(Time, ([(0,0)-(6,1)],(0,0),(2.49,0),(2.5,0.2),(6,0.2)))" } : node));

const node = (id: string, kind: GraphNode["kind"], extra: Partial<GraphNode> = {}): GraphNode => ({ id, label: id, kind, x: 0, y: 0, detail: "", ...extra });

describe("equations read only what arrows bring in (Vensim's convention)", () => {
  it("finds nothing in Thu Flu as Vensim drew it: every input has an arrow, Policy 2's Time comes from <Time>", () => {
    expect(missingArrowIssues(thuFlu.value.nodes, thuFlu.value.edges)).toEqual([]);
  });

  it("flags the no-STEP Policy 1, which reads Time with no <Time> arrow, and clears it once one is drawn", () => {
    const issues = missingArrowIssues(noStep, thuFlu.value.edges);
    expect(issues).toEqual([{
      code: "equation_missing_arrow",
      severity: "error",
      message: "Policy 1 Effect of mask wearing on average contacts reads Time, but no arrow brings it in. Add a hidden variable <Time> and draw an arrow from it, as in Vensim.",
      nodeIds: [policy1],
      linkIds: [],
    }]);
    const secondTime = node("time_shadow_2", "shadow", { label: "Time", shadowOf: SHADOW_TIME_ID });
    expect(missingArrowIssues([...noStep, secondTime], [...thuFlu.value.edges, { id: "time-policy-1", from: "time_shadow_2", to: policy1 }])).toEqual([]);
    // The Issues panel shows it as an error.
    expect(diagnoseModel(noStep, thuFlu.value.edges).find((diagnostic) => diagnostic.code === "equation_missing_arrow")?.severity).toBe("error");
  });

  it("asks for an arrow from a variable an equation reads, and accepts one from a hidden copy instead", () => {
    const nodes = [node("demand", "variable", { equation: "10" }), node("orders", "variable", { equation: "demand * 2" })];
    expect(missingArrowIssues(nodes, [])[0]).toMatchObject({ message: "orders reads demand, but there is no arrow from demand (or a hidden copy of it). Draw that arrow so the diagram shows the cause, as in Vensim.", nodeIds: ["orders", "demand"] });
    expect(missingArrowIssues(nodes, [{ id: "a", from: "demand", to: "orders" }])).toEqual([]);
    const copy = node("copy", "shadow", { shadowOf: "demand" });
    expect(missingArrowIssues([...nodes, copy], [{ id: "a", from: "copy", to: "orders" }])).toEqual([]);
  });

  it("checks flow rates, accepts older arrows into the flow's stock, and never asks for an arrow from a flow", () => {
    const nodes = [node("stock", "stock", { initialValue: 1 }), node("cloud", "cloud"), node("rate", "variable", { equation: "2" }), node("reader", "variable", { equation: "Fill * 2" })];
    const flow: GraphEdge = { id: "fill", from: "cloud", to: "stock", kind: "flow", label: "Fill", equation: "rate" };
    expect(missingArrowIssues(nodes, [flow]).map((issue) => issue.linkIds)).toEqual([["fill"]]);
    expect(missingArrowIssues(nodes, [flow, { id: "a", from: "rate", to: "fill" }])).toEqual([]);
    expect(missingArrowIssues(nodes, [flow, { id: "a", from: "rate", to: "stock" }])).toEqual([]);
    // "reader" uses the flow Fill: Kelger cannot draw an arrow from a flow, so no note is raised.
    expect(missingArrowIssues(nodes, [flow, { id: "a", from: "rate", to: "fill" }]).some((issue) => issue.nodeIds.includes("reader"))).toBe(false);
  });

  it("covers the control variables too, through their hidden copies", () => {
    const nodes = [node("ratio", "variable", { equation: "TIME STEP * 2" })];
    expect(missingArrowIssues(nodes, [])[0]?.message).toBe("ratio reads TIME STEP, but no arrow brings it in. Add a hidden variable <TIME STEP> and draw an arrow from it, as in Vensim.");
    const step = node("step", "shadow", { label: "TIME STEP", shadowOf: "__time_step__" });
    expect(missingArrowIssues([...nodes, step], [{ id: "a", from: "step", to: "ratio" }])).toEqual([]);
  });
});

describe("Studio runs refuse a model with a missing arrow (requireArrows)", () => {
  const settings = { finalTime: 6, timeStep: 0.0625, timeUnit: "month" };
  const strict = { requireArrows: true };
  const message = "Policy 1 Effect of mask wearing on average contacts reads Time, but no arrow brings it in. Add a hidden variable <Time> and draw an arrow from it, as in Vensim.";

  it("Simulate, slider mode and sensitivity all stop with the same message", () => {
    const run = simulate(noStep, thuFlu.value.edges, settings, {}, strict);
    expect(run.errors).toEqual([message]);
    expect(run.points).toEqual([]);
    expect(runSynthesim(noStep, thuFlu.value.edges, settings, initialOverrides(noStep, thuFlu.value.edges), strict).errors).toEqual([message]);
    expect(runSensitivity2All(noStep, thuFlu.value.edges, settings, "infected", undefined, strict).errors).toEqual([message]);
  });

  it("runs once the <Time> arrow is drawn, and the engine without the flag is unchanged", () => {
    const secondTime = node("time_shadow_2", "shadow", { label: "Time", shadowOf: SHADOW_TIME_ID });
    const fixed = simulate([...noStep, secondTime], [...thuFlu.value.edges, { id: "time-policy-1", from: "time_shadow_2", to: policy1 }], settings, {}, strict);
    expect(fixed.errors).toEqual([]);
    expect(fixed.series.find((series) => series.id === "infected")!.values.at(-1)).toBeCloseTo(22.3824, 3);
    expect(simulate(noStep, thuFlu.value.edges, settings).errors).toEqual([]);
  });

  it("does not apply to causal loop diagrams, which run without equations", () => {
    const cld = [node("a", "variable", { equation: "b" }), node("b", "variable", { equation: "1" })];
    expect(simulate(cld, [{ id: "ba", from: "b", to: "a", polarity: "+" }], {}, {}, strict).errors).toEqual([]);
  });
});
