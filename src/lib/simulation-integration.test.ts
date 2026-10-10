import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { checkModelDimensions } from "@/lib/dimensions";
import { INVENTORY_TASK_SETTINGS, INVENTORY_TASK_VALUES, inventoryTaskEdges, inventoryTaskNodes } from "@/lib/inventory-task-model";
import { fromSimulationSettings, parseModelSettings, toSimulationSettings, validateModelSettings, toModelSettingsDraft } from "@/lib/model-settings";
import { flowCauses } from "@/lib/equation-causes";
import { diagnoseModel } from "@/lib/model-diagnostics";
import { runSensitivity2All } from "@/lib/sensitivity";
import { createSessionFile, parseSessionFile } from "@/lib/session-file";
import { SHADOW_TIME_ID, createShadowNode } from "@/lib/shadow-variables";
import { simulate } from "@/lib/simulation";
import { createSimulationRun, canCompareSimulationRun } from "@/lib/simulation-runs";
import { initialOverrides, reconcileOverrides, runSynthesim, sliderRange } from "@/lib/synthesim";

/**
 * Integration tests across the simulation surfaces: the Simulate button,
 * comparison runs, Simulate on each slider change and the project's time
 * bounds must all agree with one another and with the engine.
 */

const stock = (id: string, initialValue: number, extra: Partial<GraphNode> = {}): GraphNode => ({ id, label: id, kind: "stock", x: 0, y: 0, detail: "", initialValue, ...extra });
const variable = (id: string, equation: string, extra: Partial<GraphNode> = {}): GraphNode => ({ id, label: id, kind: "variable", x: 0, y: 0, detail: "", equation, ...extra });
const clouds: GraphNode[] = [{ id: "source", label: "source", kind: "cloud", x: 0, y: 0, detail: "" }, { id: "sink", label: "sink", kind: "cloud", x: 0, y: 0, detail: "" }];
const inflow = (id: string, to: string, equation: string, extra: Partial<GraphEdge> = {}): GraphEdge => ({ id, from: "source", to, kind: "flow", label: id, equation, ...extra });

describe("Simulate and slider mode agree", () => {
  it("slider mode at the constants' own values reproduces the Simulate run exactly", () => {
    const base = simulate(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS);
    const live = runSynthesim(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, initialOverrides(inventoryTaskNodes, inventoryTaskEdges));
    expect(live.errors).toEqual([]);
    expect(live.times).toEqual(base.points.map((point) => point.time));
    for (const series of base.series) expect(live.series[series.id]).toEqual(series.values);
  });

  it("moving the delay slider equals the panel's delay comparison run", () => {
    const { delayId } = INVENTORY_TASK_VALUES;
    for (const delayValue of INVENTORY_TASK_VALUES.delayValues) {
      const comparison = simulate(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, { delayId, delayValue });
      const live = runSynthesim(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, { ...initialOverrides(inventoryTaskNodes, inventoryTaskEdges), [delayId]: delayValue });
      expect(live.series.inventory).toEqual(comparison.series.find((series) => series.id === "inventory")!.values);
    }
  });

  it("moving the parameter slider equals the panel's parameter comparison run", () => {
    const { parameterId } = INVENTORY_TASK_VALUES;
    for (const parameterValue of INVENTORY_TASK_VALUES.parameterValues) {
      const comparison = simulate(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, { parameterId, parameterValue });
      const live = runSynthesim(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, { ...initialOverrides(inventoryTaskNodes, inventoryTaskEdges), [parameterId]: parameterValue });
      expect(live.series.inventory).toEqual(comparison.series.find((series) => series.id === "inventory")!.values);
    }
  });

  it("keeps sliders in step with the model: removed constants drop out, new ones join at their value, moved ones keep their slider value", () => {
    const moved = { ...initialOverrides(inventoryTaskNodes, inventoryTaskEdges), "delivery-delay": 6 };
    const withoutTarget = inventoryTaskNodes.filter((node) => node.id !== "target-inventory");
    const withExtra = [...inventoryTaskNodes, variable("Safety_stock", "20")];
    expect(Object.keys(reconcileOverrides(moved, withoutTarget, inventoryTaskEdges))).not.toContain("target-inventory");
    expect(reconcileOverrides(moved, withExtra, inventoryTaskEdges)).toMatchObject({ "delivery-delay": 6, Safety_stock: 20 });
    // A stale override for a deleted constant would otherwise fail the whole run.
    expect(runSynthesim(withoutTarget, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, reconcileOverrides(moved, withoutTarget, inventoryTaskEdges)).errors).not.toEqual([]);
    expect(runSynthesim(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS, moved).errors).toEqual([]);
  });

  it("slider ranges never depend on where the slider currently is", () => {
    const range = sliderRange(3);
    expect(sliderRange(3)).toEqual(range);
    expect(range.min).toBeLessThan(3);
    expect(range.max).toBeGreaterThan(3);
    expect((range.max - range.min) / range.step).toBeGreaterThanOrEqual(100);
  });
});

describe("time bounds flow through every run", () => {
  it("round-trips project settings and applies them to Simulate and slider mode alike", () => {
    const draft = toModelSettingsDraft({ timeUnit: "week", initialTime: 0, finalTime: 30, timeStep: 0.5 });
    const validation = validateModelSettings(draft);
    expect(validation.ok).toBe(true);
    if (!validation.ok) return;
    const settings = toSimulationSettings(validation.settings);
    expect(settings).toEqual({ initialTime: 0, finalTime: 30, timeStep: 0.5, savePer: 0.5, timeUnit: "week" });
    expect(parseModelSettings(fromSimulationSettings(settings))).toEqual(validation.settings);
    const base = simulate(inventoryTaskNodes, inventoryTaskEdges, settings);
    const live = runSynthesim(inventoryTaskNodes, inventoryTaskEdges, settings, initialOverrides(inventoryTaskNodes, inventoryTaskEdges));
    expect(base.points).toHaveLength(61);
    expect(live.times.at(-1)).toBe(30);
    expect(live.series.inventory).toEqual(base.series.find((series) => series.id === "inventory")!.values);
  });

  it("refuses to overlay comparison runs made under different time bounds", () => {
    const first = createSimulationRun(simulate(inventoryTaskNodes, inventoryTaskEdges, INVENTORY_TASK_SETTINGS), {}, { modelRevision: 1, nodes: inventoryTaskNodes });
    expect(canCompareSimulationRun(first, 1, INVENTORY_TASK_SETTINGS)).toBe(true);
    expect(canCompareSimulationRun(first, 1, { ...INVENTORY_TASK_SETTINGS, finalTime: 30 })).toBe(false);
    expect(canCompareSimulationRun(first, 2, INVENTORY_TASK_SETTINGS)).toBe(false);
  });
});

describe("regressions", () => {
  it("does not promise time scaling when the project has no time unit", () => {
    // Inferred units cannot scale: the checker must not claim ×12, and a per-month flow into an inferred-week model is a mismatch.
    const tank = stock("Tank", 0, { units: "litre" });
    const monthly = inflow("Fill", "Tank", "1", { units: "litre/month" });
    const weekly = inflow("Drain", "Tank", "1", { units: "litre/week", from: "Tank", to: "sink" });
    const issues = checkModelDimensions([tank, ...clouds], [monthly, weekly], undefined);
    expect(issues.some((issue) => issue.severity === "warning" && issue.message.includes("scaled ×"))).toBe(false);
    expect(issues.some((issue) => issue.severity === "error" && issue.message.includes("Mixed time units"))).toBe(true);
    // With the unit chosen, the same model runs and scales: 1 litre/month ≈ 0.23 litre/week in, 1 litre/week out.
    const chosen = simulate([tank, ...clouds], [monthly, weekly], { finalTime: 1, timeStep: 1, timeUnit: "week", allowNegativeStocks: true });
    expect(chosen.errors).toEqual([]);
    expect(chosen.series.find((series) => series.id === "Tank")!.values[1]).toBeCloseTo(12 / 52.1775 - 1, 4);
  });

  it("rejects a level function in a stock's INTEG box with a clear message instead of crashing the run", () => {
    const nodes = [stock("Level", 0, { equation: "DELAY3(Rate, 2)" }), variable("Rate", "5"), ...clouds];
    const result = simulate(nodes, [], { finalTime: 2 });
    const issue = result.issues.find((entry) => entry.code === "unsupported_function");
    expect(issue?.message).toContain("put DELAY or SMOOTH in a flow or variable");
    expect(issue?.nodeIds).toEqual(["Level"]);
    expect(result.errors.some((message) => message.includes("can only be used inside a simulation run"))).toBe(false);
  });

  it("scales a delay constant through a slider override the same as through the model", () => {
    const nodes = (lag: string) => [stock("Level", 0), variable("Input", "STEP(10, 0)"), variable("Lag", lag, { units: "month" }), variable("Out", "DELAY1(Input, Lag)"), ...clouds];
    const edges = [inflow("in", "Level", "Out")];
    const settings = { finalTime: 3, timeStep: 0.25, timeUnit: "year" };
    const direct = simulate(nodes("24"), edges, settings);
    const live = runSynthesim(nodes("12"), edges, settings, { Lag: 24 });
    expect(live.series.Out).toEqual(direct.points.map((point) => point.values.out));
  });
});

describe("unit mismatches are reported, not blocking, on every run surface (as in Vensim)", () => {
  // Thu Flu with “Probability of meeting infected” declared in People: INFECTED / Total Population is dmnl.
  const people = { units: "people" };
  const nodes: GraphNode[] = [
    stock("Infected", 1, people),
    variable("Total", "600", people),
    variable("Duration", "0.3", { units: "month" }),
    variable("Probability", "Infected / Total", people),
    ...clouds,
  ];
  const edges: GraphEdge[] = [inflow("Recovery", "Infected", "Infected / Duration * Probability", { units: "people/month" })];
  const settings = { finalTime: 6, timeStep: 0.0625, timeUnit: "month" };
  const message = "Probability: the equation works out to dmnl, but the units are people.";

  it("Simulate runs and carries the mismatch as a note, like Vensim after its Units Check", () => {
    const run = simulate(nodes, edges, settings);
    expect(run.errors).toEqual([]);
    expect(run.points).toHaveLength(97);
    expect(run.warnings).toContain(message);
    const fixed = nodes.map((node) => (node.id === "Probability" ? { ...node, units: "dmnl" } : node));
    expect(simulate(fixed, edges, settings).warnings).not.toContain(message);
  });

  it("slider mode, comparison runs and sensitivity run the same model", () => {
    expect(runSynthesim(nodes, edges, settings, initialOverrides(nodes, edges)).errors).toEqual([]);
    expect(simulate(nodes, edges, settings, { parameterId: "Duration", parameterValue: 0.5 }).errors).toEqual([]);
    const sensitivity = runSensitivity2All(nodes, edges, settings, "Infected");
    expect(sensitivity.errors).toEqual([]);
  });

  it("the Issues panel lists the mismatch as a units_invalid note on the element", () => {
    const issue = diagnoseModel(nodes, edges).find((diagnostic) => diagnostic.code === "units_invalid" && diagnostic.message === message);
    expect(issue).toMatchObject({ severity: "warning", nodeIds: ["Probability"] });
  });

  it("units Kelger cannot read still stop the run", () => {
    const unreadable = nodes.map((node) => (node.id === "Total" ? { ...node, units: "people//year" } : node));
    expect(simulate(unreadable, edges, settings).errors).toContain("Total: Invalid units");
    expect(diagnoseModel(unreadable, edges).find((diagnostic) => diagnostic.code === "units_invalid")?.severity).toBe("error");
  });

  it("missing units stay quiet in the Issues panel and the model still runs", () => {
    const legacy = nodes.map(({ units: _units, ...node }) => node);
    const legacyEdges = edges.map(({ units: _units, ...edge }) => edge);
    const run = simulate(legacy, legacyEdges, settings);
    expect(run.errors).toEqual([]);
    expect(run.warnings.join()).toContain("units are missing");
    expect(diagnoseModel(legacy, legacyEdges).some((diagnostic) => diagnostic.code === "units_invalid")).toBe(false);
  });
});

describe("shadow (hidden) variables behave as their originals", () => {
  const withUnits = parseSessionFile(JSON.parse(readFileSync(fileURLToPath(new URL("../../thu-flu-sfd.json", import.meta.url)), "utf8")));
  if (!withUnits.ok) throw new Error(withUnits.error);
  // Thu Flu's bare 10 and 0.65 fail the units check, as in Vensim; units are not what these tests are about, so runs use the model without them.
  const thuFlu = { ok: true as const, value: { ...withUnits.value, nodes: withUnits.value.nodes.map(({ units: _units, ...node }) => node), edges: withUnits.value.edges.map(({ units: _units, ...edge }) => edge) } };
  const settings = { finalTime: 6, timeStep: 0.0625, timeUnit: "month" };
  const policy2 = "policy_2_effect_of_mask_wearing_on_transmission_coefficient";
  // Thu Flu as drawn in Vensim: <Time> sits under Policy 2 with an arrow into it.
  const timeShadow = createShadowNode({ id: SHADOW_TIME_ID, label: "Time", kind: "builtin" }, { x: 658, y: 845 }, "shadow-time");
  const withTime = { nodes: [...thuFlu.value.nodes, timeShadow], edges: [...thuFlu.value.edges, { id: "time-arrow", from: "shadow-time", to: policy2 }] };
  const codes = (nodes: GraphNode[], edges: GraphEdge[]) => diagnoseModel(nodes, edges).map((diagnostic) => `${diagnostic.severity}:${diagnostic.code}`).sort();

  it("a <Time> shadow changes neither the run nor the findings", () => {
    const plain = simulate(thuFlu.value.nodes, thuFlu.value.edges, settings);
    const shadowed = simulate(withTime.nodes, withTime.edges, settings);
    expect(shadowed.errors).toEqual([]);
    expect(shadowed.series).toEqual(plain.series);
    expect(codes(withTime.nodes, withTime.edges)).toEqual(codes(thuFlu.value.nodes, thuFlu.value.edges));
  });

  it("an arrow from a shadow of INFECTED stands in for the arrow from INFECTED", () => {
    const shadow = createShadowNode({ id: "infected", label: "INFECTED", kind: "stock" }, { x: 1100, y: 80 }, "shadow-infected");
    const edges = thuFlu.value.edges.map((edge) => (edge.id === "a23" ? { ...edge, id: "a23s", from: "shadow-infected" } : edge));
    const nodes = [...thuFlu.value.nodes, shadow];
    expect(codes(nodes, edges)).toEqual(codes(thuFlu.value.nodes, thuFlu.value.edges));
    const recovery = edges.find((edge) => edge.id === "recovery_rate")!;
    expect(flowCauses(recovery, nodes, edges).filter((cause) => cause.role === "input").map((cause) => cause.label)).toEqual(["Recovery duration", "INFECTED"]);
    expect(simulate(nodes, edges, settings).series).toEqual(simulate(thuFlu.value.nodes, thuFlu.value.edges, settings).series);
  });

  it("a feedback loop closed through a shadow is still a loop, and a same-step cycle through one is still an error", () => {
    const a = variable("A", "B + 1");
    const b = variable("B", "A * 2");
    const tank = stock("Tank", 0);
    const shadowB = createShadowNode({ id: "B", label: "B", kind: "variable" }, { x: 0, y: 0 }, "shadow-b");
    const cycle = diagnoseModel([a, b, tank, shadowB], [{ id: "ab", from: "A", to: "B" }, { id: "ba", from: "shadow-b", to: "A" }]);
    expect(cycle.find((diagnostic) => diagnostic.code === "algebraic_cycle")?.severity).toBe("error");
    const marker: GraphNode = { id: "R", label: "R", kind: "loop", x: 0, y: 0, detail: "" };
    const loop = diagnoseModel([variable("A", "1"), variable("B", "1"), marker, shadowB], [{ id: "ab", from: "A", to: "B" }, { id: "ba", from: "shadow-b", to: "A" }]);
    expect(loop.map((diagnostic) => diagnostic.code)).not.toContain("loop_without_cycle");
  });

  it("the Issues panel reports an arrow into a shadow and a shadow whose original was deleted", () => {
    const into = diagnoseModel(withTime.nodes, [...withTime.edges, { id: "bad", from: "total_population", to: "shadow-time" }]);
    expect(into.find((diagnostic) => diagnostic.code === "shadow_has_input")).toMatchObject({ severity: "error", nodeIds: ["shadow-time"], linkIds: ["bad"] });
    const orphan = createShadowNode({ id: "gone", label: "Gone", kind: "variable" }, { x: 0, y: 0 }, "shadow-gone");
    expect(diagnoseModel([...thuFlu.value.nodes, orphan], [...thuFlu.value.edges, { id: "o", from: "shadow-gone", to: "average_contacts" }]).find((diagnostic) => diagnostic.code === "shadow_missing_original")?.message).toBe("<Gone> shows a variable that is no longer in the model. Delete it or add a new shadow.");
  });

  it("units and equations ignore shadows: no missing-units warning and no new name for equations", () => {
    expect(checkModelDimensions([...withUnits.value.nodes, timeShadow], [...withUnits.value.edges, { id: "time-arrow", from: "shadow-time", to: policy2 }], "month")).toEqual(checkModelDimensions(withUnits.value.nodes, withUnits.value.edges, "month"));
    const shadowNamedLikeVariable = createShadowNode({ id: "infected", label: "INFECTED", kind: "stock" }, { x: 0, y: 0 }, "shadow-infected");
    const run = simulate([...thuFlu.value.nodes, shadowNamedLikeVariable], thuFlu.value.edges, settings);
    expect(run.errors).toEqual([]);
  });

  it("survives a model file export and import, and a file without the original's id is refused", () => {
    const file = JSON.parse(JSON.stringify(createSessionFile("thu-flu", "Thu Flu", withTime.nodes, withTime.edges)));
    const parsed = parseSessionFile(file);
    expect(parsed.ok && parsed.value.nodes.find((node) => node.id === "shadow-time")).toEqual(timeShadow);
    const broken = { ...file, nodes: file.nodes.map((node: GraphNode) => (node.id === "shadow-time" ? { ...node, shadowOf: undefined } : node)) };
    expect(parseSessionFile(broken)).toEqual({ ok: false, error: "Import failed: hidden variable \"shadow-time\" must name the variable it shows." });
  });
});
