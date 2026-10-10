import { describe, expect, it } from "vitest";
import { evaluateExpression, checkExpression, simulateModel } from "@/lib/simulation";
import { parseUnits, checkModelDimensions } from "@/lib/dimensions";
import { parseSessionFile } from "@/lib/session-file";
import sample from "../../sand-pile-functions.json";

const at = (expression: string, time: number) => evaluateExpression(expression, new Map([["time", time], ["time_step", 1]]));
describe("SFD functions", () => {
  it("evaluates STEP on the sampled time grid and PULSE as a finite rate switch", () => {
    expect([4, 5, 6].map((t) => at("STEP(10, 5)", t))).toEqual([0, 10, 10]);
    expect([4, 5, 6].map((t) => at("PULSE(5, 1)", t))).toEqual([0, 1, 0]);
  });
  it("interpolates coordinate and legacy lookups and holds endpoints", () => {
    // Vensim writes the chart-axis range `[(x0,y0)-(x1,y1)]` before the pairs; it is accepted and ignored.
    for (const equation of ["WITH LOOKUP(TIME, ((0,0), (5,20), (10,10)))", "WITH LOOKUP(TIME, ([(0,0)-(10,20)], (0,0), (5,20), (10,10)))", "LOOKUP(TIME, 0, 5, 10, 0, 20, 10)"]) {
      expect([-1, 2.5, 5, 7.5, 15].map((t) => at(equation, t))).toEqual([0, 10, 20, 15, 10]);
      expect(checkExpression(equation, []).ok).toBe(true);
    }
    expect(() => at("LOOKUP(TIME, 0, 0, 1, 2)", 1)).toThrow("strictly increase");
    expect(checkExpression("LOOKUP(1,2,3)", []).ok).toBe(false);
  });
  it("supports bounded RAMP, lazy IF THEN ELSE, and exponent precedence", () => {
    expect([0, 2, 4, 9].map((t) => at("RAMP(3, 2, 4)", t))).toEqual([0, 0, 6, 6]);
    expect(at("IF THEN ELSE(TIME = 0, 0, 1/TIME)", 0)).toBe(0);
    expect(at("-2^2", 0)).toBe(-4);
    expect(at("2^3^2", 0)).toBe(512);
    expect(checkExpression("IF(1, 3, UNKNOWN_FUNCTION(2))", []).ok).toBe(false);
  });
  it("supports PULSE TRAIN, ZIDZ/XIDZ, POWER, LOG with a base and rejects stateful functions outside a run", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((t) => at("PULSE TRAIN(1, 1, 2, 5)", t))).toEqual([0, 1, 0, 1, 0, 1, 0]);
    expect(at("ZIDZ(4, 0) + XIDZ(4, 0, 9) + ZIDZ(4, 2)", 0)).toBe(11);
    expect(at("POWER(3, 2) + LOG(100, 10) + LOG(EXP(1))", 0)).toBeCloseTo(12);
    expect(() => at("4 / 0", 0)).toThrow(expect.objectContaining({ code: "division_by_zero" }));
    expect(() => at("nope", 0)).toThrow(expect.objectContaining({ code: "unknown_variable" }));
    expect(() => at("DELAY FIXED(1, 2, 3)", 0)).toThrow("can only be used inside a simulation run");
    expect(checkExpression("DELAY1(a, b) + SMOOTH3(a, 2)", ["a", "b"]).ok).toBe(true);
    expect(checkExpression("PULSE TRAIN(1, 2)", []).ok).toBe(false);
  });
  it("imports the example and produces the documented stock levels", () => {
    const parsed = parseSessionFile(sample);
    if (!parsed.ok) throw new Error(parsed.error);
    const result = simulateModel(parsed.value.nodes, parsed.value.edges, 24, 1, { timeUnit: "day" });
    expect(result.errors).toEqual([]);
    // Vensim's Units Check warns, without stopping, when a lookup reads a dimensioned input such as TIME.
    expect(result.warnings).toEqual(["Lookup supply: the lookup reads an input in day; lookups usually take a dimensionless input (Vensim warns about this too)."]);
    const step = result.series.find((s) => s.id === "step-sand")!.values;
    const lookup = result.series.find((s) => s.id === "lookup-sand")!.values;
    expect([step[5], step[10], step[24]]).toEqual([50, 150, 430]);
    expect([lookup[5], lookup[10], lookup[24]]).toEqual([40, 120, 260]);
  });
  it("checks rate and equation units, including mixed time scales", () => {
    const parsed = parseSessionFile(sample);
    if (!parsed.ok) throw new Error(parsed.error);
    const { nodes, edges } = parsed.value;
    expect(parseUnits("kg/day^2")).toEqual({ kg: 1, day: -2 });
    expect(checkModelDimensions(nodes, edges.map((e) => ({ ...e, units: "kg" }))).some((i) => i.kind === "mismatch")).toBe(true);
    // Rates declared per day still run in a yearly model: they are scaled, and the learner is told so.
    const yearly = simulateModel(nodes, edges, 2, 1, { timeUnit: "year" });
    expect(yearly.errors).toEqual([]);
    // The warning names the conversion; the scaled values themselves are checked through the run.
    expect(yearly.warnings.join()).toContain("Some values use days. Kelger converts stock-flow rates and delay times to years.");
    const bad = [...nodes, { id: "bad", label: "Bad", kind: "variable" as const, x: 0, y: 0, detail: "", units: "kg", equation: "step_sand + TIME" }];
    // Mixed units inside an equation are reported, as Vensim's Units Check does, and the model still runs.
    const mixed = simulateModel(bad, edges);
    expect(mixed.errors).toEqual([]);
    expect(mixed.warnings.join()).toContain("Bad: cannot combine kg with day in this equation");
  });
  it("resolves equations from references instead of array or arrow order", () => {
    const parsed = parseSessionFile(sample);
    if (!parsed.ok) throw new Error(parsed.error);
    const nodes = [...parsed.value.nodes, { id: "summary", label: "Summary", kind: "variable" as const, x: 0, y: 0, detail: "", units: "kg/day", equation: "step_supply" }];
    expect(simulateModel(nodes, parsed.value.edges).errors).toEqual([]);
  });
});
