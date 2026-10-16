import { describe, expect, it } from "vitest";
import { minimizePowell } from "./powell";

describe("bounded Powell", () => {
  it("finds a coupled minimum across differently scaled parameters without leaving bounds", () => {
    const result = minimizePowell(([a, b]) => {
      expect(a).toBeGreaterThanOrEqual(-10); expect(a).toBeLessThanOrEqual(10);
      expect(b).toBeGreaterThanOrEqual(0); expect(b).toBeLessThanOrEqual(10000);
      return (a + b / 1000 - 5) ** 2 + (2 * a - b / 1000 - 1) ** 2;
    }, [{ id: "a", start: -4, min: -10, max: 10 }, { id: "b", start: 8000, min: 0, max: 10000 }]);
    expect(result.status).toBe("converged");
    expect(result.values[0]).toBeCloseTo(2, 3); expect(result.values[1]).toBeCloseTo(3000, 0);
    expect(result.error).toBeLessThan(1e-8);
  });
  it("finds a boundary solution and retains a best fit when the budget ends", () => {
    const bound = [{ id: "a", start: 0.5, min: 0, max: 1 }];
    expect(minimizePowell(([x]) => (x - 2) ** 2, bound).values[0]).toBe(1);
    const limited = minimizePowell(([x]) => (x - 0.3) ** 2, bound, { maxEvaluations: 10 });
    expect(limited.status).toBe("limit"); expect(limited.evaluations).toBe(10); expect(limited.error).toBeLessThan(0.04);
  });
  it("distinguishes insensitive objectives and invalid candidates", () => {
    const bound = [{ id: "a", start: 0.5, min: 0, max: 1 }];
    expect(minimizePowell(() => 2, bound).status).toBe("insensitive");
    expect(minimizePowell(() => Infinity, bound).status).toBe("failed");
    expect(minimizePowell(([x]) => x < 0.2 ? Infinity : (x - 0.8) ** 2, bound).values[0]).toBeCloseTo(0.8, 4);
    expect(() => minimizePowell(() => 1, [{ ...bound[0], min: 1 }])).toThrow(/bounds/);
    expect(() => minimizePowell(() => 1, bound, { parameterTolerance: NaN })).toThrow(/tolerances/);
  });
  it("finds improvements inside a narrow valid interval instead of abandoning the finite start", () => {
    const result = minimizePowell(([x]) => x <= 0.1 ? (x - 0.03) ** 2 : Infinity, [{ id: "x", start: 0.05, min: 0, max: 1 }]);
    expect(result.status).toBe("converged");
    expect(result.values[0]).toBeCloseTo(0.03, 5);
    expect(result.error).toBeLessThan(1e-12);
  });
  it.each([1e-200, 1e-30, 1, 1e200, 1e300])("keeps convergence and sensitivity invariant under objective scaling by %s", scale => {
    const result = minimizePowell(([x, y]) => scale * ((x + y - 1) ** 2 + (2 * x - y) ** 2), [
      { id: "x", start: 0.8, min: 0, max: 1 }, { id: "y", start: 0.1, min: 0, max: 1 },
    ], { maxEvaluations: 3000 });
    expect(result.status).toBe("converged");
    expect(result.values[0]).toBeCloseTo(1 / 3, 5);
    expect(result.values[1]).toBeCloseTo(2 / 3, 5);
    expect(result.error / scale).toBeLessThan(1e-12);
  });
  it("solves a coupled constrained minimum and preserves an exactly optimal starting value", () => {
    const constrained = minimizePowell(([x, y]) => (x + y - 2) ** 2 + (x - y) ** 2, [
      { id: "x", start: 0, min: 0, max: 0.5 }, { id: "y", start: 3, min: 0, max: 3 },
    ]);
    expect(constrained.values[0]).toBe(0.5); expect(constrained.values[1]).toBeCloseTo(1, 5);
    expect(constrained.error).toBeCloseTo(0.5, 10);
    const start = minimizePowell(([x]) => x ** 2, [{ id: "x", start: 0, min: -1e16, max: 1 }]);
    expect(start.values[0]).toBe(0); expect(start.error).toBe(0);
  });
  it("recovers from an invalid starting point and isolates progress snapshots from the search state", () => {
    const result = minimizePowell(([x]) => x < 0.2 ? NaN : (x - 0.7) ** 2, [{ id: "x", start: 0, min: 0, max: 1 }], {}, snapshot => { snapshot.values[0] = 100; });
    expect(result.status).toBe("converged"); expect(result.values[0]).toBeCloseTo(0.7, 5);
    expect(result.error).toBeLessThan(1e-12);
  });
  it("recovers analytically known minima across deterministic rotated quadratics and parameter units", () => {
    let state = 1701;
    const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; };
    for (let trial = 0; trial < 12; trial++) {
      const n = 2 + trial % 4, truth = Array.from({ length: n }, () => 0.1 + 0.8 * random());
      const matrix = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => i === j ? n : random() - 0.5));
      const bounds = truth.map((_, i) => { const width = 10 ** (2 * i - 3); return { id: String(i), min: -width, max: width, start: (2 * random() - 1) * width }; });
      const result = minimizePowell(values => matrix.reduce((total, row) => total + row.reduce((sum, coefficient, j) => sum + coefficient * ((values[j] - bounds[j].min) / (bounds[j].max - bounds[j].min) - truth[j]), 0) ** 2, 0), bounds, { maxEvaluations: 5000 });
      expect(result.status).toBe("converged");
      result.values.forEach((value, i) => expect((value - bounds[i].min) / (bounds[i].max - bounds[i].min)).toBeCloseTo(truth[i], 5));
      expect(result.error).toBeLessThan(1e-10);
    }
  });
  it("evaluates exact endpoints even when a wide asymmetric bound loses precision in its width", () => {
    const result = minimizePowell(([x]) => (x - 1) ** 2, [{ id: "x", start: 0, min: -1e16, max: 1 }]);
    expect(result.values[0]).toBe(1);
    expect(result.error).toBe(0);
  });
  it("follows the curved Rosenbrock valley and keeps the best finite candidate at a strict evaluation limit", () => {
    const bounds = [{ id: "x", start: -1.2, min: -2, max: 2 }, { id: "y", start: 1, min: -1, max: 3 }];
    const rosenbrock = ([x, y]: number[]) => 100 * (y - x * x) ** 2 + (1 - x) ** 2;
    const result = minimizePowell(rosenbrock, bounds, { maxEvaluations: 3000 });
    expect(result.status).toBe("converged");
    expect(result.values[0]).toBeCloseTo(1, 4); expect(result.values[1]).toBeCloseTo(1, 4);
    let calls = 0, best = Infinity;
    const limited = minimizePowell(values => { calls++; const error = rosenbrock(values); best = Math.min(best, error); return error; }, bounds, { maxEvaluations: 10 });
    expect(limited.evaluations).toBe(calls); expect(calls).toBe(10);
    expect(limited.error).toBe(best); expect(rosenbrock(limited.values)).toBe(best);
    expect(limited.status).toBe("limit");
  });
});
