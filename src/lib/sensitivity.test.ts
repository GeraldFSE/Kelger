import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadMdl } from "./vensim-mdl-fixture";
import { listSensitivityTargets, runSensitivity2All, sensitivityMetrics, sortSensitivityRows, type SensitivityResult } from "./sensitivity";
import { simulate } from "./simulation";

/**
 * Vensim PLE 10.4 Sensitivity2All on the deer model (variable of interest:
 * deer, ±10 % on every constant), as printed in its Tornado graph. Vensim's
 * "difference in variance" bars are var(run) − var(base) − mean(base); the
 * expected values below are var(run) − var(base), i.e. Vensim's numbers plus
 * the base mean (1153.99).
 */
const VENSIM = {
  "birth_fraction": {
    minus: { mad: 184.62, sse: 1.31937e6, variance: -108309 + 1153.99, payoffIntegrated: -15.9984, payoffFinal: -5.00001 },
    plus: { mad: 356.238, sse: 4.71665e6, variance: 493285 + 1153.99, payoffIntegrated: 30.8701, payoffFinal: 54.8633 },
  },
  "normal_death_fraction": {
    minus: { mad: 247.502, sse: 2.85253e6, variance: 402945 + 1153.99, payoffIntegrated: 21.4476, payoffFinal: 47.4094 },
    plus: { mad: 92.8487, sse: 298892, variance: -71594.4 + 1153.99, payoffIntegrated: -8.0459, payoffFinal: -4.54546 },
  },
  "carrying_capacity": {
    minus: { mad: 81.769, sse: 308933, variance: -120653 + 1153.99, payoffIntegrated: -7.08577, payoffFinal: -10 },
    plus: { mad: 78.6897, sse: 297280, variance: 131211 + 1153.99, payoffIntegrated: 6.81894, payoffFinal: 10 },
  },
};

function deer() {
  const graph = loadMdl(readFileSync(fileURLToPath(new URL("./__fixtures__/vensim/deer.mdl", import.meta.url)), "utf8"));
  return { nodes: graph.nodes.map(({ units: _units, ...node }) => node), edges: graph.edges, settings: graph.settings };
}

describe("Sensitivity2All", () => {
  it("reproduces Vensim's tornado values for the deer model", () => {
    const { nodes, edges, settings } = deer();
    const result = runSensitivity2All(nodes, edges, settings, "deer") as SensitivityResult;
    expect(result.errors).toEqual([]);
    expect(result.target).toMatchObject({ id: "deer", kind: "stock" });
    expect(result.rows.map((row) => row.id).sort()).toEqual(["birth_fraction", "carrying_capacity", "normal_death_fraction"]);
    for (const row of result.rows) {
      const expected = VENSIM[row.id as keyof typeof VENSIM];
      expect(row.minus.value).toBeCloseTo(row.value * 0.9, 12);
      expect(row.plus.value).toBeCloseTo(row.value * 1.1, 12);
      for (const side of ["minus", "plus"] as const) {
        for (const [display, vensim] of Object.entries(expected[side])) {
          const value = row[side].metrics[display as keyof typeof expected.minus];
          expect(Math.abs(value - vensim) / Math.max(Math.abs(vensim), 1), `${row.id} ${side} ${display}: ${value} vs Vensim ${vensim}`).toBeLessThan(2e-5);
        }
      }
    }
  });

  it("orders rows by impact for the chosen display and hides zero-impact rows", () => {
    const { nodes, edges, settings } = deer();
    const result = runSensitivity2All(nodes, edges, settings, "deer") as SensitivityResult;
    expect(sortSensitivityRows(result.rows, "payoffFinal").map((row) => row.id)).toEqual(["birth_fraction", "normal_death_fraction", "carrying_capacity"]);
    expect(sortSensitivityRows(result.rows, "mad").map((row) => row.id)).toEqual(["birth_fraction", "normal_death_fraction", "carrying_capacity"]);
    // A constant the target does not depend on has no impact and is hidden.
    const withSpare = [...nodes, { id: "spare", label: "spare", kind: "variable" as const, equation: "7", x: 0, y: 0, detail: "" }];
    const spare = runSensitivity2All(withSpare, edges, settings, "deer") as SensitivityResult;
    expect(spare.rows.map((row) => row.id)).toContain("spare");
    expect(sortSensitivityRows(spare.rows, "mad").map((row) => row.id)).not.toContain("spare");
    expect(sortSensitivityRows(spare.rows, "mad", false).map((row) => row.id)).toContain("spare");
  });

  it("offers stocks, flows and computed variables as targets, never constants", () => {
    const { nodes, edges, settings } = deer();
    const targets = listSensitivityTargets(nodes, edges, simulate(nodes, edges, settings));
    expect(targets.map((target) => target.id)).toEqual(expect.arrayContaining(["deer", "birth_rate", "effect_of_carry_capacity"]));
    expect(targets.map((target) => target.id)).not.toContain("birth_fraction");
    const flow = runSensitivity2All(nodes, edges, settings, "death_rate") as SensitivityResult;
    expect(flow.errors).toEqual([]);
    expect(flow.rows[0].plus.series).toHaveLength(21);
  });

  it("reports base-run errors and unknown targets instead of a tornado", () => {
    const { nodes, edges, settings } = deer();
    expect(runSensitivity2All(nodes, edges, settings, "nope").errors).toEqual(["Choose a stock, flow or computed variable to compare."]);
    expect(runSensitivity2All(nodes.filter((node) => node.id !== "birth_fraction"), edges, settings, "deer").errors.length).toBeGreaterThan(0);
    expect(sensitivityMetrics([0, 0], [1, 1]).payoffFinal).toBeNaN();
  });
});
