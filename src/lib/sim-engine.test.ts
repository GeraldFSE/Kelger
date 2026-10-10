import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { compileSimulationModel } from "@/lib/sim-model";
import { checkExpression, evaluateExpression, simulate, type SimulationIssue, type SimulationResult } from "@/lib/simulation";

/** Minimal builders so each test reads as a Vensim equation listing. */
const stock = (id: string, initialValue: number, extra: Partial<GraphNode> = {}): GraphNode => ({ id, label: id, kind: "stock", x: 0, y: 0, detail: "", initialValue, ...extra });
const variable = (id: string, equation: string, extra: Partial<GraphNode> = {}): GraphNode => ({ id, label: id, kind: "variable", x: 0, y: 0, detail: "", equation, ...extra });
const cloud = (id: string): GraphNode => ({ id, label: id, kind: "cloud", x: 0, y: 0, detail: "" });
const inflow = (id: string, to: string, equation: string): GraphEdge => ({ id, from: "source", to, kind: "flow", label: id, equation });
const outflow = (id: string, from: string, equation: string): GraphEdge => ({ id, from, to: "sink", kind: "flow", label: id, equation });
const clouds = [cloud("source"), cloud("sink")];

const series = (result: SimulationResult, id: string) => result.series.find((entry) => entry.id === id)?.values ?? [];
const value = (result: SimulationResult, name: string) => result.points.map((point) => point.values[name]);
const close = (actual: number[], expected: number[], digits = 6) => actual.forEach((entry, index) => expect(entry).toBeCloseTo(expected[index], digits));
const errorOf = (result: SimulationResult, code: SimulationIssue["code"]) => result.issues.find((issue) => issue.code === code && issue.severity === "error");

describe("time semantics", () => {
  it("runs from INITIAL TIME to FINAL TIME in TIME STEP increments and exposes the control builtins", () => {
    const nodes = [stock("Level", 0), variable("Clock", "TIME"), variable("Controls", "INITIAL_TIME * 1000 + FINAL_TIME * 10 + TIME_STEP"), variable("Saver", "SAVEPER"), ...clouds];
    const result = simulate(nodes, [inflow("in", "Level", "1")], { initialTime: 2, finalTime: 4, timeStep: 0.5, savePer: 0.5 });
    expect(result.errors).toEqual([]);
    expect(result.points.map((point) => point.time)).toEqual([2, 2.5, 3, 3.5, 4]);
    expect(value(result, "clock")).toEqual([2, 2.5, 3, 3.5, 4]);
    expect(value(result, "controls")[0]).toBe(2 * 1000 + 4 * 10 + 0.5);
    expect(value(result, "saver")[0]).toBe(0.5);
  });

  it("saves output every SAVEPER while integrating every TIME STEP", () => {
    const result = simulate([stock("Level", 0), ...clouds], [inflow("in", "Level", "TIME")], { initialTime: 0, finalTime: 2, timeStep: 0.25, savePer: 1 });
    expect(result.points.map((point) => point.time)).toEqual([0, 1, 2]);
    // ∫ t dt with Euler at dt = 0.25: sum of 0, .25, .5, .75 × .25 = 0.375 at t = 1; 1.75 at t = 2.
    close(series(result, "Level"), [0, 0.375, 1.75]);
    expect(result.settings.savePer).toBe(1);
  });

  it("keeps floating-point time on the grid so STEP fires exactly at its start time", () => {
    const result = simulate([stock("Level", 0), variable("Signal", "STEP(1, 0.3)"), ...clouds], [inflow("in", "Level", "Signal")], { initialTime: 0, finalTime: 0.6, timeStep: 0.1 });
    expect(result.points.map((point) => point.time)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6]);
    expect(value(result, "signal")).toEqual([0, 0, 0, 1, 1, 1, 1]);
  });

  it("rejects a non-positive TIME STEP and an empty window as structured errors", () => {
    const nodes = [stock("Level", 1), ...clouds];
    expect(errorOf(simulate(nodes, [inflow("in", "Level", "1")], { timeStep: 0 }), "invalid_time_step")?.message).toContain("TIME STEP must be greater than zero");
    expect(errorOf(simulate(nodes, [inflow("in", "Level", "1")], { timeStep: -1 }), "invalid_time_step")).toBeTruthy();
    expect(errorOf(simulate(nodes, [inflow("in", "Level", "1")], { initialTime: 5, finalTime: 5 }), "invalid_time_range")).toBeTruthy();
    expect(errorOf(simulate(nodes, [inflow("in", "Level", "1")], { timeStep: 0.0001, finalTime: 240 }), "step_limit")).toBeTruthy();
  });
});

describe("stock integration (INTEG)", () => {
  it("grows a stock exponentially with Euler steps: level(t + dt) = level(t) + rate × dt", () => {
    const result = simulate([stock("Population", 100), variable("Growth_rate", "0.1"), ...clouds], [inflow("Births", "Population", "Population * Growth_rate")], { finalTime: 3, timeStep: 1 });
    expect(result.errors).toEqual([]);
    close(series(result, "Population"), [100, 110, 121, 133.1]);
  });

  it("decays a stock through an outflow", () => {
    const result = simulate([stock("Water", 80), ...clouds], [outflow("Leak", "Water", "Water * 0.5")], { finalTime: 3, timeStep: 1 });
    close(series(result, "Water"), [80, 40, 20, 10]);
  });

  it("balances an inventory with an inflow and an outflow", () => {
    const nodes = [stock("Inventory", 50), variable("Demand", "8"), variable("Orders", "10"), ...clouds];
    const result = simulate(nodes, [inflow("Deliveries", "Inventory", "Orders"), outflow("Sales", "Inventory", "Demand")], { finalTime: 5, timeStep: 1 });
    close(series(result, "Inventory"), [50, 52, 54, 56, 58, 60]);
    close(series(result, "Deliveries"), [10, 10, 10, 10, 10, 10]);
  });

  it("matches the SDX test-models teacup case under Euler integration", () => {
    // Teacup Temperature = INTEG(-Heat Loss to Room, 180); Heat Loss = (Teacup − Room) / Characteristic Time; Room 70; time 10; dt 0.125.
    const nodes = [stock("Teacup_Temperature", 180), variable("Room_Temperature", "70"), variable("Characteristic_Time", "10"), ...clouds];
    const edges = [outflow("Heat_Loss_to_Room", "Teacup_Temperature", "(Teacup_Temperature - Room_Temperature) / Characteristic_Time")];
    const result = simulate(nodes, edges, { initialTime: 0, finalTime: 30, timeStep: 0.125, savePer: 0.125 });
    expect(result.errors).toEqual([]);
    const temperature = series(result, "Teacup_Temperature");
    // Euler closed form: 70 + 110 × (1 − dt / 10)^(t / dt).
    const expected = result.points.map((point) => 70 + 110 * (1 - 0.125 / 10) ** Math.round(point.time / 0.125));
    close(temperature, expected, 6);
    expect(temperature.at(-1)!).toBeCloseTo(75.37, 1);
  });

  it("uses ordinary Euler accounting and reports negative levels when explicitly prohibited", () => {
    const nodes = [stock("Level", 5), ...clouds];
    expect(series(simulate(nodes, [outflow("Drain", "Level", "10")], { finalTime: 2 }), "Level")).toEqual([5, -5, -15]);
    expect(errorOf(simulate(nodes, [outflow("Drain", "Level", "10")], { finalTime: 2, allowNegativeStocks: false }), "negative_stock")?.nodeIds).toEqual(["Level"]);
    expect(series(simulate(nodes, [outflow("Drain", "Level", "10")], { finalTime: 2, allowNegativeStocks: true }), "Level")).toEqual([5, -5, -15]);
  });
});

describe("Vensim functions", () => {
  const probe = (equation: string, settings = { finalTime: 6, timeStep: 1 }) => {
    const result = simulate([stock("Level", 0), variable("Probe", equation), ...clouds], [inflow("in", "Level", "Probe")], settings);
    expect(result.errors).toEqual([]);
    return value(result, "probe");
  };

  it("STEP, RAMP and PULSE follow the sampled time", () => {
    expect(probe("STEP(4, 2)")).toEqual([0, 0, 4, 4, 4, 4, 4]);
    expect(probe("RAMP(2, 1, 4)")).toEqual([0, 0, 2, 4, 6, 6, 6]);
    expect(probe("PULSE(2, 2)")).toEqual([0, 0, 1, 1, 0, 0, 0]);
  });

  it("PULSE TRAIN repeats a pulse until its end time", () => {
    expect(probe("PULSE TRAIN(1, 1, 2, 5)")).toEqual([0, 1, 0, 1, 0, 1, 0]);
    expect(probe("PULSE_TRAIN(0, 2, 3, 20)", { finalTime: 7, timeStep: 1 })).toEqual([1, 1, 0, 1, 1, 0, 1, 1]);
  });

  it("IF THEN ELSE only evaluates the chosen branch", () => {
    expect(probe("IF THEN ELSE(TIME < 3, 1, 2)")).toEqual([1, 1, 1, 2, 2, 2, 2]);
    expect(probe("IF_THEN_ELSE(TIME = 0, 0, 10 / TIME)")).toEqual([0, 10, 5, 10 / 3, 2.5, 2, 10 / 6]);
  });

  it("ZIDZ and XIDZ define division by zero; plain division reports it against the element", () => {
    expect(probe("ZIDZ(10, TIME)")).toEqual([0, 10, 5, 10 / 3, 2.5, 2, 10 / 6]);
    expect(probe("XIDZ(10, TIME, -1)")).toEqual([-1, 10, 5, 10 / 3, 2.5, 2, 10 / 6]);
    const result = simulate([stock("Level", 0), variable("Bad", "10 / TIME"), ...clouds], [inflow("in", "Level", "Bad")], { finalTime: 2 });
    const issue = errorOf(result, "division_by_zero");
    expect(issue?.nodeIds).toEqual(["Bad"]);
    expect(issue?.variableId).toBe("Bad");
    expect(issue?.equation).toBe("10 / TIME");
    expect(issue?.time).toBe(0);
    expect(issue?.message).toContain("Bad: Division by zero");
  });

  it("interpolates lookups and holds the end values", () => {
    expect(probe("WITH LOOKUP(TIME, ((1,10), (3,30), (5,20)))")).toEqual([10, 10, 20, 30, 25, 20, 20]);
    expect(probe("LOOKUP(TIME * 2, 0, 4, 8, 0, 8, 0)")).toEqual([0, 4, 8, 4, 0, 0, 0]);
  });

  it("supports MIN, MAX, ABS, POWER, SQRT, EXP, LN, LOG and trigonometry", () => {
    // T = TIME / TIME STEP is dimensionless, as exponents and logarithm arguments must be.
    expect(probe("MIN(TIME, 3) + MAX(TIME, 3)")).toEqual([3, 4, 5, 6, 7, 8, 9]);
    expect(probe("ABS(2 - TIME)")).toEqual([2, 1, 0, 1, 2, 3, 4]);
    expect(probe("POWER(2, TIME / TIME_STEP)")).toEqual([1, 2, 4, 8, 16, 32, 64]);
    expect(probe("SQRT(TIME * TIME)")).toEqual([0, 1, 2, 3, 4, 5, 6]);
    close(probe("LN(EXP(TIME / TIME_STEP))"), [0, 1, 2, 3, 4, 5, 6]);
    close(probe("LOG(POWER(10, TIME / TIME_STEP), 10)"), [0, 1, 2, 3, 4, 5, 6]);
    close(probe("SIN(0) + COS(0) + TAN(0) + TIME / TIME_STEP"), [1, 2, 3, 4, 5, 6, 7]);
  });

  it("reports a non-finite result against the element that produced it", () => {
    const result = simulate([stock("Level", 0), variable("Huge", "EXP(TIME / TIME_STEP * 1000)"), ...clouds], [inflow("in", "Level", "Huge")], { finalTime: 3 });
    const issue = errorOf(result, "nonfinite_result");
    expect(issue?.nodeIds).toEqual(["Huge"]);
    expect(issue?.time).toBe(1);
  });
});

describe("delays", () => {
  const settings = { initialTime: 0, finalTime: 12, timeStep: 0.5, savePer: 0.5 };

  it("DELAY FIXED shifts its input by a whole number of steps and holds the initial value before that", () => {
    const nodes = [stock("Level", 0), variable("Orders", "STEP(10, 1)"), variable("Deliveries", "DELAY FIXED(Orders, 2, 3)"), ...clouds];
    const result = simulate(nodes, [inflow("in", "Level", "Deliveries")], settings);
    expect(result.errors).toEqual([]);
    const deliveries = value(result, "deliveries");
    // t < 2: initial 3; t ≥ 3: the step that started at t = 1 arrives 2 later.
    expect(deliveries.slice(0, 4)).toEqual([3, 3, 3, 3]);
    expect(deliveries.slice(4, 6)).toEqual([0, 0]);
    expect(deliveries.slice(6, 10)).toEqual([10, 10, 10, 10]);
  });

  it("DELAY FIXED enforces a minimum delay of one TIME STEP", () => {
    const nodes = [stock("Level", 0), variable("Orders", "TIME"), variable("Now", "DELAY_FIXED(Orders, 0, 99)"), ...clouds];
    const result = simulate(nodes, [inflow("in", "Level", "Now")], { finalTime: 3, timeStep: 1 });
    expect(value(result, "now")).toEqual([99, 0, 1, 2]);
  });

  it("DELAY1 is a first-order exponential delay that conserves material", () => {
    const nodes = [stock("Level", 0), variable("Input", "STEP(10, 1)"), variable("Output", "DELAY1(Input, 2)"), ...clouds];
    const result = simulate(nodes, [inflow("in", "Level", "Output")], settings);
    expect(result.errors).toEqual([]);
    const output = value(result, "output");
    // Level L with inflow 10 (from t = 1) and outflow L / 2, Euler dt 0.5: output(t) = L / 2.
    let level = 0;
    const expected = result.points.map((point) => { const out = level / 2; level += ((point.time >= 1 ? 10 : 0) - out) * 0.5; return out; });
    close(output, expected);
    expect(output[0]).toBe(0);
    expect(output.at(-1)!).toBeGreaterThan(9.9);
    expect(output.every((entry, index) => index === 0 || entry >= output[index - 1] - 1e-9)).toBe(true);
  });

  it("DELAY1I and SMOOTHI start from an explicit initial value", () => {
    const nodes = [stock("Level", 0), variable("Input", "5"), variable("D", "DELAY1I(Input, 2, 1)"), variable("S", "SMOOTHI(Input, 2, 1)"), ...clouds];
    const result = simulate(nodes, [inflow("in", "Level", "D + S")], { finalTime: 2, timeStep: 1 });
    expect(value(result, "d")[0]).toBe(1);
    expect(value(result, "s")[0]).toBe(1);
    // SMOOTH: s(t + dt) = s + (input − s) / 2 × dt → 1, 3, 4.
    expect(value(result, "s")).toEqual([1, 3, 4]);
  });

  it("DELAY3 conserves material, lags by the delay time and starts equal to its input", () => {
    const nodes = [stock("Received", 0), variable("Input", "PULSE(1, 0.5) * 20"), variable("Output", "DELAY3(Input, 3)"), ...clouds];
    const result = simulate(nodes, [inflow("in", "Received", "Output")], { initialTime: 0, finalTime: 40, timeStep: 0.5, savePer: 0.5 });
    expect(result.errors).toEqual([]);
    const output = value(result, "output");
    const times = result.points.map((point) => point.time);
    // A pulse of 20 × 0.5 = 10 units goes in; all of it comes out eventually.
    expect(series(result, "Received").at(-1)!).toBeCloseTo(10, 3);
    // Mean transit time of the output equals the delay time (plus the pulse's own timing), up to Euler error.
    const mass = output.reduce((sum, entry) => sum + entry * 0.5, 0);
    const meanTime = output.reduce((sum, entry, index) => sum + entry * 0.5 * times[index], 0) / mass;
    expect(meanTime - 1).toBeCloseTo(3, 0);
    expect(output[0]).toBe(0);
    const peakIndex = output.indexOf(Math.max(...output));
    expect(times[peakIndex]).toBeGreaterThan(1.5);
    expect(times[peakIndex]).toBeLessThan(5);
    const initial = simulate([stock("Level", 0), variable("Input", "7"), variable("Output", "DELAY3(Input, 3)"), ...clouds], [inflow("in", "Level", "Output")], { finalTime: 2, timeStep: 1 });
    expect(value(initial, "output")).toEqual([7, 7, 7]);
  });

  it("SMOOTH3 tracks a step gradually without overshoot", () => {
    const nodes = [stock("Level", 0), variable("Input", "STEP(10, 0)"), variable("Output", "SMOOTH3(Input, 4)"), ...clouds];
    const result = simulate(nodes, [inflow("in", "Level", "Output")], { finalTime: 30, timeStep: 0.25, savePer: 1 });
    const output = value(result, "output");
    expect(output.every((entry, index) => index === 0 || (entry >= output[index - 1] - 1e-9 && entry <= 10 + 1e-9))).toBe(true);
    expect(output.at(-1)!).toBeGreaterThan(9.9);
  });

  it("initialises a delay from an input computed later in the evaluation order", () => {
    // Deliveries reads Orders through DELAY1, and Orders reads Deliveries algebraically: only the state link breaks the loop.
    const nodes = [stock("Level", 0), variable("Deliveries", "DELAY1(Orders, 2)"), variable("Orders", "6 + Deliveries * 0"), ...clouds];
    const result = simulate(nodes, [inflow("in", "Level", "Deliveries")], { finalTime: 2, timeStep: 1 });
    expect(result.errors).toEqual([]);
    expect(value(result, "deliveries")[0]).toBe(6);
  });

  it("rejects a delay time of zero or less with the element and equation named", () => {
    const nodes = [stock("Level", 0), variable("Lag", "0"), variable("Slow", "DELAY3(5, Lag)"), ...clouds];
    const result = simulate(nodes, [inflow("in", "Level", "Slow")], { finalTime: 2 });
    const issue = errorOf(result, "invalid_argument");
    expect(issue?.message).toContain("DELAY3 needs a delay time greater than zero");
    expect(issue?.nodeIds).toEqual(["Slow"]);
    expect(issue?.equation).toBe("DELAY3(5, Lag)");
    const fixed = simulate([stock("Level", 0), variable("Slow", "DELAY FIXED(5, -1, 0)"), ...clouds], [inflow("in", "Level", "Slow")], { finalTime: 2 });
    expect(errorOf(fixed, "invalid_argument")?.message).toContain("DELAY FIXED needs a delay time of zero or more");
  });

  it("can only be used inside a simulation", () => {
    expect(() => evaluateExpression("DELAY1(1, 2)", new Map())).toThrow("DELAY1 can only be used inside a simulation run");
    expect(checkExpression("DELAY3(Orders, Lag)", ["Orders", "Lag"]).ok).toBe(true);
  });

  it("keeps the legacy global delay as a fixed shift of every flow", () => {
    const result = simulate([stock("Level", 0), ...clouds], [inflow("in", "Level", "10")], { finalTime: 4, timeStep: 1 }, { globalDelay: 2 });
    expect(series(result, "Level")).toEqual([0, 0, 0, 10, 20]);
    expect(result.warnings).toContain("Flow effects are delayed by 2 time units.");
  });
});

describe("structural diagnostics", () => {
  it("detects a circular dependency and names every element on the cycle", () => {
    const nodes = [stock("Level", 0), variable("A", "B + 1"), variable("B", "C * 2"), variable("C", "A"), ...clouds];
    const result = simulate(nodes, [inflow("in", "Level", "A")], {});
    const issue = errorOf(result, "circular_dependency");
    expect(issue?.message).toContain("Circular dependency");
    expect(new Set(issue?.nodeIds)).toEqual(new Set(["A", "B", "C"]));
    expect(result.points).toEqual([]);
  });

  it("does not treat a loop through a stock or a delay as circular", () => {
    const nodes = [stock("Level", 10), variable("Rate", "Level * 0.1"), variable("Lagged", "DELAY1(Rate, 2)"), ...clouds];
    expect(simulate(nodes, [inflow("in", "Level", "Lagged")], {}).errors).toEqual([]);
  });

  it("reports unknown variables, invalid equations and unsupported functions with element ids", () => {
    const nodes = [stock("Level", 0), variable("A", "Nope * 2"), variable("B", "2 +"), variable("C", "FOO(1)"), ...clouds];
    const result = simulate(nodes, [inflow("in", "Level", "A + B + C")], {});
    expect(errorOf(result, "unknown_variable")?.nodeIds).toEqual(["A"]);
    expect(errorOf(result, "unknown_variable")?.equation).toBe("Nope * 2");
    expect(errorOf(result, "invalid_equation")?.nodeIds).toEqual(["B"]);
    expect(errorOf(result, "unsupported_function")?.nodeIds).toEqual(["C"]);
  });

  it("reports missing initial values, missing equations, invalid flow endpoints and duplicate names", () => {
    const nodes: GraphNode[] = [stock("Level", 0, { initialValue: undefined }), variable("Empty", ""), variable("Twin", "1"), variable("twin_2", "2", { label: "Twin" }), ...clouds];
    const edges: GraphEdge[] = [inflow("in", "Level", "1"), { id: "bad", from: "Empty", to: "Level", kind: "flow", label: "Bad", equation: "1" }];
    const result = simulate(nodes, edges, {});
    expect(errorOf(result, "missing_initial_value")?.nodeIds).toEqual(["Level"]);
    expect(errorOf(result, "missing_equation")?.nodeIds).toEqual(["Empty"]);
    expect(errorOf(result, "invalid_stock_flow")?.linkIds).toEqual(["bad"]);
    expect(new Set(errorOf(result, "duplicate_name")?.nodeIds)).toEqual(new Set(["Twin", "twin_2"]));
  });

  it("compiles a UI-independent model with parameters, delays and an evaluation order", () => {
    const nodes = [stock("Inventory", 10), variable("Demand", "4"), variable("Lag", "3"), variable("Orders", "Demand + (20 - Inventory) / 2"), variable("Arrivals", "DELAY3(Orders, Lag)"), ...clouds];
    const { model, issues } = compileSimulationModel(nodes, [inflow("Deliveries", "Inventory", "Arrivals"), outflow("Sales", "Inventory", "Demand")], { finalTime: 10 });
    expect(issues.filter((issue) => issue.severity === "error")).toEqual([]);
    expect(model?.stocks[0]).toMatchObject({ id: "Inventory", initialValue: 10, inflows: [{ id: "Deliveries", scale: 1 }], outflows: [{ id: "Sales", scale: 1 }] });
    expect(model?.parameters.map((parameter) => parameter.id)).toEqual(["Demand", "Lag"]);
    expect(model?.delays.map((parameter) => parameter.id)).toEqual(["Lag"]);
    expect(model?.dependencies.Arrivals).toEqual(["Lag"]);
    const order = model!.equations.map((equation) => equation.id);
    expect(order.indexOf("Demand")).toBeLessThan(order.indexOf("Orders"));
    expect(order.indexOf("Orders")).toBeLessThan(order.indexOf("Arrivals"));
    expect(order.indexOf("Arrivals")).toBeLessThan(order.indexOf("Deliveries"));
  });
});

describe("runs and variations", () => {
  const nodes = [stock("Inventory", 100), variable("Demand", "10"), variable("Target", "100"), variable("Adjust", "4"), variable("Lag", "3"), variable("Orders", "MAX(0, Demand + (Target - Inventory) / Adjust)"), ...clouds];
  const edges = [inflow("Deliveries", "Inventory", "DELAY3(Orders, Lag)"), outflow("Sales", "Inventory", "Demand + STEP(5, 5)")];
  const settings = { finalTime: 40, timeStep: 0.25, savePer: 1 };

  it("is deterministic across repeated runs", () => {
    const first = simulate(nodes, edges, settings);
    const second = simulate(nodes, edges, settings);
    expect(first.errors).toEqual([]);
    expect(second.points).toEqual(first.points);
    expect(second.series).toEqual(first.series);
  });

  it("changes the output when an approved parameter is varied", () => {
    const base = series(simulate(nodes, edges, settings), "Inventory");
    const varied = series(simulate(nodes, edges, settings, { parameterId: "Adjust", parameterValue: 8 }), "Inventory");
    expect(varied).not.toEqual(base);
    expect(Math.min(...varied)).toBeLessThan(Math.min(...base));
  });

  it("changes the output when a delay is varied and rejects a non-positive delay", () => {
    const base = series(simulate(nodes, edges, settings), "Inventory");
    const slower = series(simulate(nodes, edges, settings, { delayId: "Lag", delayValue: 6 }), "Inventory");
    expect(slower).not.toEqual(base);
    expect(Math.min(...slower)).toBeLessThan(Math.min(...base));
    const bad = simulate(nodes, edges, settings, { delayId: "Lag", delayValue: 0 });
    expect(errorOf(bad, "delay_nonpositive")?.nodeIds).toEqual(["Lag"]);
  });

  it("rejects a variation that names a non-parameter", () => {
    const result = simulate(nodes, edges, settings, { parameterId: "Inventory", parameterValue: 5 });
    expect(errorOf(result, "unknown_parameter")?.message).toContain("Inventory is not a variable");
  });
});

describe("stock INTEG equation", () => {
  it("uses the stock's own equation as its net rate when present, else the diagram's flows", () => {
    const births = variable("Births", "Rabbits * 0.1");
    const deaths = variable("Deaths", "Rabbits * 0.05");
    const structural = simulate([stock("Rabbits", 100), ...clouds], [inflow("in", "Rabbits", "Rabbits * 0.1"), outflow("out", "Rabbits", "Rabbits * 0.05")], { finalTime: 2, timeStep: 1 });
    close(series(structural, "Rabbits"), [100, 105, 110.25]);
    const withEquation = simulate([stock("Rabbits", 100, { equation: "Births - Deaths" }), births, deaths, ...clouds], [], { finalTime: 2, timeStep: 1 });
    expect(withEquation.errors).toEqual([]);
    close(series(withEquation, "Rabbits"), [100, 105, 110.25]);
    // The INTEG equation wins over connected flows, so a stock can be defined either way.
    const both = simulate([stock("Rabbits", 100, { equation: "0" }), ...clouds], [inflow("in", "Rabbits", "10")], { finalTime: 2, timeStep: 1 });
    close(series(both, "Rabbits"), [100, 100, 100]);
  });

  it("reports an unknown name or bad syntax in the INTEG equation against the stock", () => {
    const unknown = simulate([stock("Rabbits", 100, { equation: "Birth_rate - 1" }), ...clouds], [], { finalTime: 2 });
    expect(errorOf(unknown, "unknown_variable")).toMatchObject({ nodeIds: ["Rabbits"], equation: "Birth_rate - 1" });
    const broken = simulate([stock("Rabbits", 100, { equation: "1 +" }), ...clouds], [], { finalTime: 2 });
    expect(errorOf(broken, "invalid_equation")?.nodeIds).toEqual(["Rabbits"]);
  });

  it("checks the INTEG equation's units as stock units per time", () => {
    const rabbits = stock("Rabbits", 100, { units: "rabbit", equation: "Births" });
    expect(simulate([rabbits, variable("Births", "5", { units: "rabbit/day" }), ...clouds], [], { finalTime: 2, timeUnit: "day" }).errors).toEqual([]);
    const wrong = simulate([rabbits, variable("Births", "5", { units: "rabbit" }), ...clouds], [], { finalTime: 2, timeUnit: "day" });
    expect(wrong.errors).toEqual([]);
    expect(wrong.warnings.join()).toContain("the flows into Rabbits work out to rabbit, but Rabbits needs rabbit/day");
  });
});

describe("time-unit scaling", () => {
  it("scales a rate declared per month into a yearly model where it changes the stock", () => {
    const tank = stock("Tank", 0, { units: "litre" });
    const monthly = simulate([tank, ...clouds], [{ ...inflow("Fill", "Tank", "1"), units: "litre/month" }], { finalTime: 2, timeStep: 1, timeUnit: "year" });
    expect(monthly.errors).toEqual([]);
    close(series(monthly, "Tank"), [0, 12, 24]);
    expect(monthly.warnings.join()).toContain("Some values use months. Kelger converts stock-flow rates and delay times to years.");
    const yearly = simulate([tank, ...clouds], [{ ...inflow("Fill", "Tank", "12"), units: "litre/year" }], { finalTime: 2, timeStep: 1, timeUnit: "year" });
    close(series(yearly, "Tank"), [0, 12, 24]);
    expect(yearly.warnings).toEqual([]);
  });

  it("scales a delay time declared in months when a delay function reads it in a yearly model", () => {
    const nodes = (delayUnits: string, delayValue: string) => [stock("Level", 0), variable("Input", "STEP(10, 0)"), variable("Lag", delayValue, { units: delayUnits }), variable("Out", "DELAY1(Input, Lag)"), ...clouds];
    const edges = [inflow("in", "Level", "Out")];
    const settings = { finalTime: 4, timeStep: 0.25, timeUnit: "year" };
    const inMonths = simulate(nodes("month", "24"), edges, settings);
    const inYears = simulate(nodes("year", "2"), edges, settings);
    expect(inMonths.errors).toEqual([]);
    expect(value(inMonths, "out")).toEqual(value(inYears, "out"));
  });

  it("does not scale anything when the project has no time unit", () => {
    const tank = stock("Tank", 0, { units: "litre" });
    const result = simulate([tank, ...clouds], [{ ...inflow("Fill", "Tank", "1"), units: "litre/month" }], { finalTime: 2, timeStep: 1 });
    close(series(result, "Tank"), [0, 1, 2]);
  });

  it("applies many parameter overrides at once", () => {
    const nodes = [stock("Level", 0), variable("A", "1"), variable("B", "2"), ...clouds];
    const result = simulate(nodes, [inflow("in", "Level", "A + B")], { finalTime: 1, timeStep: 1 }, { parameterOverrides: { A: 10, B: 20 } });
    close(series(result, "Level"), [0, 30]);
    expect(errorOf(simulate(nodes, [inflow("in", "Level", "A + B")], { finalTime: 1 }, { parameterOverrides: { Level: 1 } }), "unknown_parameter")).toBeTruthy();
  });
});
