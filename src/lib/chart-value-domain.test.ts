import { describe, expect, it } from "vitest";
import { chartValueDomain } from "./chart-value-domain";

describe("chartValueDomain", () => {
  it("zooms around a positive series instead of forcing the axis to zero", () => {
    const domain = chartValueDomain([{ points: [
      { time: 0, value: 3_945_920 }, { time: 30, value: 3_350_115 },
    ] }], [0, 30]);

    expect(domain[0]).toBeGreaterThan(3_000_000);
    expect(domain[1]).toBeGreaterThan(3_945_920);
    expect(domain[0]).toBeLessThan(3_350_115);
  });

  it("keeps zero visible when a series starts at zero", () => {
    expect(chartValueDomain([{ points: [{ time: 0, value: 0 }, { time: 1, value: 8 }] }], [0, 1])[0]).toBe(0);
  });

  it("uses only values in the current time window and visible series", () => {
    const domain = chartValueDomain([
      { points: [{ time: 0, value: -100 }, { time: 1, value: 20 }, { time: 2, value: 30 }] },
    ], [1, 2]);
    expect(domain[0]).toBeGreaterThan(0);
    expect(domain[1]).toBeGreaterThanOrEqual(30);
  });

  it("creates a stable range for a constant value", () => {
    const [low, high] = chartValueDomain([{ points: [{ time: 0, value: 5 }, { time: 1, value: 5 }] }], [0, 1]);
    expect(low).toBeLessThan(5);
    expect(high).toBeGreaterThan(5);
  });
});
