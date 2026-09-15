import { describe, expect, it } from "vitest";

import { timeScaleFactor } from "@/lib/dimensions";

describe("timeScaleFactor", () => {
  it("converts a declared time unit into the model's", () => {
    expect(timeScaleFactor("units/month", "year")).toBeCloseTo(12, 9);
    expect(timeScaleFactor("month", "year")).toBeCloseTo(1 / 12, 9);
    expect(timeScaleFactor("people/day", "week")).toBeCloseTo(7, 9);
    expect(timeScaleFactor("kg/day^2", "week")).toBeCloseTo(49, 9);
    expect(timeScaleFactor("units/year", "year")).toBeNull();
    expect(timeScaleFactor("units", "year")).toBeNull();
    expect(timeScaleFactor("units/month", undefined)).toBeNull();
    expect(timeScaleFactor("units/month", "time")).toBeNull();
  });
});
