import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode } from "./demo-model";
import { simulate, simulateModel } from "./simulation";
import { compileSimulationModel, normalizeSettings } from "./sim-model";
import { evaluateTree, parseExpression } from "./equation";

const stock = (id = "S", initialValue = 0): GraphNode => ({ id, label: id, kind: "stock", initialValue, x: 0, y: 0, detail: "" });
const variable = (id: string, equation: string): GraphNode => ({ id, label: id, kind: "variable", equation, x: 0, y: 0, detail: "" });
const run = (equation: string) => simulate([stock(), variable("Probe", equation)], [], { finalTime: 4, timeStep: 1 });
const values = (result: ReturnType<typeof simulate>, name = "probe") => {
  expect(result.errors).toEqual([]);
  return result.points.map((point) => point.values[name]);
};

describe("simulation correctness regressions", () => {
  it("conserves a transfer even when it exhausts the source stock", () => {
    const edges: GraphEdge[] = [{ id: "move", label: "Transfer", from: "A", to: "B", kind: "flow", equation: "10" }];
    const result = simulate([stock("A", 5), stock("B")], edges, { finalTime: 2 });
    expect(values(result, "a")).toEqual([5, -5, -15]);
    expect(result.points.map((point) => point.values.a + point.values.b)).toEqual([5, 5, 5]);
  });

  it.each([NaN, Infinity, -Infinity])("rejects explicit nonfinite controls (%s)", (bad) => {
    for (const key of ["initialTime", "finalTime", "timeStep", "savePer"] as const) {
      expect(normalizeSettings({ [key]: bad }).issues.some((issue) => issue.severity === "error")).toBe(true);
    }
    expect(simulateModel([stock()], [], 2, bad).errors.length).toBeGreaterThan(0);
  });

  it("rejects misaligned and shorter-than-step windows without emitting out-of-range output", () => {
    for (const finalTime of [0.1, 1.4, 1.6]) {
      const result = simulate([stock()], [], { finalTime, timeStep: 1 });
      expect(result.issues).toContainEqual(expect.objectContaining({ code: "invalid_time_range", severity: "error" }));
      expect(result.points).toEqual([]);
    }
    expect(normalizeSettings({ savePer: 1.5, timeStep: 1 }).issues).toContainEqual(expect.objectContaining({ code: "invalid_save_period", severity: "error" }));
  });

  it("enforces the saved-point limit, including both endpoints", () => {
    expect(normalizeSettings({ finalTime: 50001 }).issues).toContainEqual(expect.objectContaining({ code: "step_limit" }));
    expect(normalizeSettings({ finalTime: 50000 }).issues).toEqual([]);
    // A 1 600-year course model at TIME STEP 1/16 saves 25 601 points and must run, as it does in Vensim.
    expect(normalizeSettings({ initialTime: 400, finalTime: 2000, timeStep: 0.0625, savePer: 0.0625 }).issues).toEqual([]);
  });

  it("retains immediate references when the same name is also delayed", () => {
    const nodes = [stock(), variable("A", "B + DELAY1I(B, 1, 0)"), variable("B", "A + 1")];
    const compiled = compileSimulationModel(nodes, []);
    expect(compiled.model).toBeNull();
    expect(compiled.issues).toContainEqual(expect.objectContaining({ code: "circular_dependency", nodeIds: expect.arrayContaining(["A", "B"]) }));
  });

  it("initializes nested delay states and advances them simultaneously", () => {
    expect(values(run("SMOOTHI(SMOOTHI(STEP(1,1),1,0),1,0)"))).toEqual([0, 0, 0, 1, 1]);
    expect(values(run("SMOOTHI(STEP(1,1),1,0) + SMOOTHI(STEP(2,1),1,0)"))).toEqual([0, 0, 3, 3, 3]);
  });

  it("advances a delay even while its IF branch is inactive", () => {
    expect(values(run("IF_THEN_ELSE(TIME < 3, 0, SMOOTHI(1, 1, 0))"))).toEqual([0, 0, 0, 1, 1]);
  });

  it("names the equation when advancing a hidden state fails", () => {
    const result = run("DELAY1I(1 / (1 - TIME), 2, 0)");
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "division_by_zero", nodeIds: ["Probe"], variableId: "Probe", equation: "DELAY1I(1 / (1 - TIME), 2, 0)", time: 1 }));
  });

  it("freezes fixed-delay duration at the start and retains enough history", () => {
    expect(values(run("DELAY_FIXED(TIME, IF_THEN_ELSE(TIME < 3, 1, 3), 99)"))).toEqual([99, 0, 1, 2, 3]);
  });

  it("rejects auxiliary overrides and multiple variations", () => {
    const nodes = [stock(), variable("Constant", "2"), variable("Aux", "Constant * 2")];
    expect(simulate(nodes, [], {}, { parameterId: "Aux", parameterValue: 3 }).issues).toContainEqual(expect.objectContaining({ code: "unknown_parameter", nodeIds: ["Aux"] }));
    expect(simulate(nodes, [], {}, { parameterId: "Constant", parameterValue: 3, globalDelay: 2 }).issues).toContainEqual(expect.objectContaining({ code: "invalid_argument" }));
  });
});

describe("translated Vensim reference cases", () => {
  // https://www.vensim.com/documentation/fn_step.html and fn_pulse.html:
  // Vensim compares the half-step test time; a zero pulse width means TIME STEP.
  it("matches STEP and PULSE boundary examples on a coarse time grid", () => {
    expect(values(run("STEP(10, 1.25)"))).toEqual([0, 10, 10, 10, 10]);
    expect(values(run("PULSE(1, 0)"))).toEqual([0, 1, 0, 0, 0]);
    expect(values(run("PULSE_TRAIN(1, 0.1, 2, 3)"))).toEqual([0, 1, 0, 1, 0]);
  });

  // https://www.vensim.com/documentation/fn_xidz.html: absolute threshold 1e-6.
  it("uses Vensim's near-zero threshold and only evaluates the required division branch", () => {
    const evalExpression = (expression: string) => evaluateTree(parseExpression(expression), new Map());
    expect(evalExpression("ZIDZ(1, 0.0000001)")).toBe(0);
    expect(evalExpression("XIDZ(1, -0.0000001, 7)")).toBe(7);
    expect(evalExpression("XIDZ(1, 2, 1/0)")).toBe(0.5);
    expect(evalExpression("ZIDZ(1/0, 0)")).toBe(0);
    expect(evalExpression("ZIDZ(1, 0.000001)")).toBe(1000000);
  });
});
