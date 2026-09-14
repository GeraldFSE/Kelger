import { describe, expect, it } from "vitest";
import { displayMean, parseScores, SCORE_FIELDS, type ScoreField } from "./research-results";
import { cloudOperation } from "./cloud-operation";
const blank = () => Object.fromEntries(SCORE_FIELDS.map(key => [key, ""])) as Record<ScoreField, string>;
describe("research scores", () => {
  it("keeps absent scores distinct from measured zero", () => {
    expect(parseScores({ ...blank(), pre_score: "0" }, false)).toMatchObject({ pre_score: 0, post_score: null, completed: false });
    expect(displayMean(null, 0)).toBe("Not collected");
    expect(displayMean(0, 3)).toBe("0.0 (n=3)");
  });
  it("rejects invalid and out-of-range scores", () => {
    for (const value of ["NaN", "Infinity", "101", "-1"]) expect(() => parseScores({ ...blank(), model_score: value }, false)).toThrow();
    expect(parseScores({ ...blank(), duration_minutes: "150" }, true).duration_minutes).toBe(150);
  });
});
describe("cloud field clearing", () => {
  it("preserves explicit clearing through JSON without mutating local patches", () => {
    const operation = { nodePatch: { units: undefined, initialValue: 0 }, edgePatch: { equation: undefined, label: "Flow" } };
    expect(JSON.parse(JSON.stringify(cloudOperation(operation)))).toEqual({ nodePatch: { units: null, initialValue: 0 }, edgePatch: { equation: null, label: "Flow" } });
    expect(operation.nodePatch.units).toBeUndefined();
  });
});
