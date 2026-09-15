import { expect, it } from "vitest";
import { summarizeUxActivity } from "./ux-analytics";
it("pools activity without leaking learning scores or double-counting distinct owners", () => {
  const result = summarizeUxActivity([{ projects: 2, owners: 1, pre_mean: 80, simulation_runs: 3 }, { projects: 1, owners: 1, simulation_runs: "4" }]);
  expect(result.projects).toBe(3);
  expect(result.simulation_runs).toBe(7);
  expect(result).not.toHaveProperty("owners");
  expect(result).not.toHaveProperty("pre_mean");
});
