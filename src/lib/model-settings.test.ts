import { describe, expect, it } from "vitest";

import { DEFAULT_MODEL_SETTINGS, fromSimulationSettings, parseModelSettings, toModelSettingsDraft, toSimulationSettings, validateModelSettings } from "@/lib/model-settings";

describe("model settings (time bounds)", () => {
  it("accepts the Vensim-style defaults and forces SAVEPER = TIME STEP", () => {
    const result = validateModelSettings(toModelSettingsDraft(DEFAULT_MODEL_SETTINGS));
    expect(result).toEqual({ ok: true, settings: { timeUnit: "month", initialTime: 0, finalTime: 100, timeStep: 1 } });
    expect(toSimulationSettings(DEFAULT_MODEL_SETTINGS)).toEqual({ initialTime: 0, finalTime: 100, timeStep: 1, savePer: 1, timeUnit: "month" });
    expect(toSimulationSettings({ ...DEFAULT_MODEL_SETTINGS, timeStep: 0.25 }).savePer).toBe(0.25);
  });

  it("reports one learner-facing error per field", () => {
    const bad = validateModelSettings({ timeUnit: "fortnight", initialTime: "", finalTime: "abc", timeStep: "0" });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(Object.keys(bad.errors).sort()).toEqual(["finalTime", "initialTime", "timeStep", "timeUnit"]);
    const order = validateModelSettings({ timeUnit: "day", initialTime: "10", finalTime: "5", timeStep: "1" });
    expect(!order.ok && order.errors.finalTime).toContain("later than INITIAL TIME");
    const grid = validateModelSettings({ timeUnit: "day", initialTime: "0", finalTime: "10.3", timeStep: "0.5" });
    expect(!grid.ok && grid.errors.finalTime).toContain("whole multiple of TIME STEP");
    const long = validateModelSettings({ timeUnit: "day", initialTime: "0", finalTime: "10000", timeStep: "0.03125" });
    expect(!long.ok && long.errors.timeStep).toContain("Use a larger TIME STEP");
  });

  it("accepts any typed positive TIME STEP that divides the window, despite floating-point rounding", () => {
    for (const [finalTime, timeStep] of [["100", "0.1"], ["7", "0.7"], ["1", "0.2"], ["30", "3"], ["12", "0.3"]]) {
      const result = validateModelSettings({ timeUnit: "day", initialTime: "0", finalTime, timeStep });
      expect(result).toEqual({ ok: true, settings: { timeUnit: "day", initialTime: 0, finalTime: Number(finalTime), timeStep: Number(timeStep) } });
    }
    const uneven = validateModelSettings({ timeUnit: "day", initialTime: "0", finalTime: "10", timeStep: "0.3" });
    expect(!uneven.ok && uneven.errors.finalTime).toContain("whole multiple of TIME STEP (0.3)");
    for (const timeStep of ["-0.5", "", "0.1.2"]) expect(validateModelSettings({ timeUnit: "day", initialTime: "0", finalTime: "10", timeStep }).ok).toBe(false);
  });

  it("parses stored JSON strictly and round-trips simulation settings", () => {
    expect(parseModelSettings({ timeUnit: "week", initialTime: 0, finalTime: 60, timeStep: 0.25 })).toEqual({ timeUnit: "week", initialTime: 0, finalTime: 60, timeStep: 0.25 });
    expect(parseModelSettings({ timeUnit: "week", initialTime: "0", finalTime: 60, timeStep: 0.25 })).toBeNull();
    expect(parseModelSettings({})).toBeNull();
    expect(parseModelSettings(null)).toBeNull();
    expect(fromSimulationSettings({ initialTime: 0, finalTime: 60, timeStep: 0.25, savePer: 1, timeUnit: "week" })).toEqual({ timeUnit: "week", initialTime: 0, finalTime: 60, timeStep: 0.25 });
    expect(fromSimulationSettings({ initialTime: 0, finalTime: 60, timeStep: 0.25, savePer: 1 }).timeUnit).toBe("month");
  });
});
