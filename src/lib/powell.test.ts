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
});
