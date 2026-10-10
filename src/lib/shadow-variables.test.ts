import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { getNodeLayout } from "@/lib/node-layout";
import { SHADOW_TIME_ID, createShadowNode, dependentShadowIds, equivalentArrows, resolveShadows, shadowDisplayLabel, shadowIssues, shadowOriginal, shadowTargets } from "@/lib/shadow-variables";

const node = (id: string, kind: GraphNode["kind"], extra: Partial<GraphNode> = {}): GraphNode => ({ id, label: id, kind, x: 0, y: 0, detail: "", ...extra });
const arrow = (from: string, to: string, extra: Partial<GraphEdge> = {}): GraphEdge => ({ id: `${from}->${to}`, from, to, ...extra });

const infected = node("Infected", "stock");
const contacts = node("Contacts", "variable", { equation: "10" });
const policy = node("Policy", "variable", { equation: "WITH LOOKUP(Time, ((0,0),(6,1)))" });
const shadowOfInfected = node("s1", "shadow", { label: "Infected", shadowOf: "Infected" });
const shadowOfTime = node("s2", "shadow", { label: "Time", shadowOf: SHADOW_TIME_ID });

describe("shadow targets", () => {
  it("lists stocks, variables, Time and the control variables case-insensitively, as Vensim's picker does; never clouds, loops, flows or shadows", () => {
    const nodes = [infected, contacts, node("Cloud", "cloud"), node("R", "loop"), node("Valve", "flow"), shadowOfInfected];
    // Vensim PLE 10.4 (Thu Flu): Average contacts, FINAL TIME, INFECTED, Infection rate, INITIAL TIME, …, SAVEPER, SUSCEPTIBLE, Time, TIME STEP, Total Population.
    expect(shadowTargets(nodes).map((target) => `${target.kind}:${target.label}`)).toEqual(["variable:Contacts", "builtin:FINAL TIME", "stock:Infected", "builtin:INITIAL TIME", "builtin:SAVEPER", "builtin:Time", "builtin:TIME STEP"]);
  });

  it("skips unnamed elements", () => {
    expect(shadowTargets([node("x", "variable", { label: "  " })]).map((target) => target.label)).toEqual(["FINAL TIME", "INITIAL TIME", "SAVEPER", "Time", "TIME STEP"]);
  });
});

describe("shadow labels and originals", () => {
  it("shows the original's current name in angle brackets, so a rename follows", () => {
    expect(shadowDisplayLabel(shadowOfInfected, [infected, shadowOfInfected])).toBe("<Infected>");
    expect(shadowDisplayLabel(shadowOfInfected, [{ ...infected, label: "INFECTED" }, shadowOfInfected])).toBe("<INFECTED>");
    expect(shadowDisplayLabel(shadowOfTime, [shadowOfTime])).toBe("<Time>");
  });

  it("keeps the name it was created with when the original is gone", () => {
    expect(shadowOriginal(shadowOfInfected, [shadowOfInfected])).toBeNull();
    expect(shadowDisplayLabel(shadowOfInfected, [shadowOfInfected])).toBe("<Infected>");
  });

  it("refuses originals that are not stocks or variables", () => {
    expect(shadowOriginal(node("s", "shadow", { shadowOf: "c" }), [node("c", "cloud")])).toBeNull();
    expect(shadowOriginal(contacts, [contacts])).toBeNull();
  });

  it("creates a shadow node that stores its original's id and name", () => {
    expect(createShadowNode({ id: "Infected", label: "Infected", kind: "stock" }, { x: 5, y: 6 }, "shadow-1")).toEqual({ id: "shadow-1", label: "Infected", kind: "shadow", x: 5, y: 6, detail: "", shadowOf: "Infected" });
  });
});

describe("resolveShadows", () => {
  it("redraws an arrow from a shadow as an arrow from its original and removes the shadow", () => {
    const { nodes, edges } = resolveShadows([infected, contacts, shadowOfInfected], [arrow("s1", "Contacts", { polarity: "+" })]);
    expect(nodes.map((entry) => entry.id)).toEqual(["Infected", "Contacts"]);
    expect(edges).toEqual([{ id: "s1->Contacts", from: "Infected", to: "Contacts", polarity: "+" }]);
  });

  it("drops arrows from a Time shadow, into a shadow, from an orphan shadow, and duplicates of a drawn arrow", () => {
    const orphan = node("s3", "shadow", { label: "Gone", shadowOf: "Gone" });
    const second = node("s4", "shadow", { label: "Infected", shadowOf: "Infected" });
    const { edges } = resolveShadows(
      [infected, contacts, policy, shadowOfInfected, shadowOfTime, orphan, second],
      [arrow("s2", "Policy"), arrow("Contacts", "s1"), arrow("s3", "Contacts"), arrow("Infected", "Contacts"), arrow("s1", "Contacts"), arrow("s4", "Policy"), arrow("s1", "Policy")],
    );
    expect(edges.map((edge) => `${edge.id}:${edge.from}>${edge.to}`)).toEqual(["Infected->Contacts:Infected>Contacts", "s4->Policy:Infected>Policy"]);
  });

  it("drops arrows from control-variable shadows like Time", () => {
    const stepShadow = node("s6", "shadow", { label: "TIME STEP", shadowOf: "__time_step__" });
    expect(shadowDisplayLabel(stepShadow, [stepShadow])).toBe("<TIME STEP>");
    expect(resolveShadows([contacts, stepShadow], [arrow("s6", "Contacts")]).edges).toEqual([]);
  });

  it("drops a shadow's arrow back into its own original", () => {
    expect(resolveShadows([infected, shadowOfInfected], [arrow("s1", "Infected")]).edges).toEqual([]);
  });

  it("returns the same arrays when there is no shadow", () => {
    const nodes = [infected, contacts];
    const edges = [arrow("Infected", "Contacts")];
    const resolved = resolveShadows(nodes, edges);
    expect(resolved.nodes).toBe(nodes);
    expect(resolved.edges).toBe(edges);
  });
});

describe("shadow issues", () => {
  it("reports a missing original, an arrow into a shadow and an unused shadow", () => {
    const orphan = node("s3", "shadow", { label: "Gone", shadowOf: "Gone" });
    const issues = shadowIssues([infected, contacts, shadowOfInfected, shadowOfTime, orphan], [arrow("Contacts", "s1"), arrow("s3", "Contacts")]);
    expect(issues.map((issue) => [issue.code, issue.severity, issue.nodeIds[0], issue.linkIds])).toEqual([
      ["shadow_has_input", "error", "s1", ["Contacts->s1"]],
      ["shadow_unused", "warning", "s2", []],
      ["shadow_missing_original", "error", "s3", ["s3->Contacts"]],
    ]);
    expect(issues[0].message).toBe("<Infected> is a shadow, so nothing can point into it. Draw the arrow into the original variable instead.");
  });

  it("finds nothing wrong with a used shadow", () => {
    expect(shadowIssues([policy, shadowOfTime], [arrow("s2", "Policy")])).toEqual([]);
  });
});

describe("dependentShadowIds", () => {
  it("returns the shadows of deleted elements, not shadows already being deleted", () => {
    const nodes = [infected, contacts, shadowOfInfected, shadowOfTime, node("s5", "shadow", { shadowOf: "Infected" })];
    expect(dependentShadowIds(nodes, ["Infected", "s5"])).toEqual(["s1"]);
    expect(dependentShadowIds(nodes, ["Contacts"])).toEqual([]);
  });
});

describe("shadow layout", () => {
  it("hugs its `<Name>` text instead of taking a variable's ellipse size", () => {
    expect(getNodeLayout(node("s", "shadow", { label: "Time" }))).toEqual({ width: 74, height: 36 });
    expect(getNodeLayout(node("s", "shadow", { label: "Recovery duration" }))).toEqual({ width: 184, height: 36 });
    // A long name wraps onto more lines at the 330px cap instead of being cut off.
    expect(getNodeLayout(node("s", "shadow", { label: "Policy 2 Effect of mask wearing on transmission coefficient" }))).toEqual({ width: 330, height: 50 });
    expect(getNodeLayout(node("v", "variable", { label: "Time" })).height).toBeGreaterThan(36);
  });
});

describe("equivalentArrows (Vensim: \"This connection already exists\")", () => {
  const second = node("s4", "shadow", { label: "Infected", shadowOf: "Infected" });
  const nodes = [infected, contacts, policy, shadowOfInfected, second];

  it("finds the original's arrow when a shadow's arrow would make the same connection, and the reverse", () => {
    const edges = [arrow("Infected", "Contacts"), arrow("s4", "Policy")];
    expect(equivalentArrows(nodes, edges, "s1", "Contacts").map((edge) => edge.id)).toEqual(["Infected->Contacts"]);
    expect(equivalentArrows(nodes, edges, "Infected", "Policy").map((edge) => edge.id)).toEqual(["s4->Policy"]);
    expect(equivalentArrows(nodes, edges, "s1", "Policy").map((edge) => edge.id)).toEqual(["s4->Policy"]);
  });

  it("ignores different targets, unrelated sources, flows and the identical arrow", () => {
    const edges = [arrow("Infected", "Contacts"), arrow("Contacts", "Policy"), { ...arrow("Infected", "Policy"), kind: "flow" as const }];
    expect(equivalentArrows(nodes, edges, "s1", "Policy")).toEqual([]);
    expect(equivalentArrows(nodes, edges, "Infected", "Contacts")).toEqual([]);
  });
});
