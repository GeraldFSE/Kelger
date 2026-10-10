import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadMdl } from "./vensim-mdl-fixture";
import { simulate } from "./simulation";
import { runSensitivity2All } from "./sensitivity";
import { initialOverrides, runSynthesim, sliderRange } from "./synthesim";
import { normalizeIdentifier } from "./sim-model";

/**
 * Reference values observed in Vensim PLE 10.4.0 (macOS) for the UTC2704
 * course models in `__fixtures__/vensim`, read from Vensim's Table tool
 * after simulating each model with its own control settings (Euler,
 * SAVEPER = TIME STEP). Vensim prints six significant digits and integrates
 * in single precision, so short runs agree to ~5e-6 and the 25 600-step
 * population run to ~5e-5. `MIN` and `STEP` were run in Vensim as
 * on-grid-equivalent lookups because that installation had no function
 * library; the engine runs the original equations.
 */

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`./__fixtures__/vensim/${name}.mdl`, import.meta.url)), "utf8");

type Expected = Array<[string, Array<[number, number]>]>;

function runFixture(name: string, settings: Record<string, number> = {}) {
  const graph = loadMdl(fixture(name));
  // Units are dropped: the course files use prose units (`trees per people per year`) the checker does not parse, and only the numbers are under test here.
  const nodes = graph.nodes.map(({ units: _units, ...node }) => node);
  const result = simulate(nodes, graph.edges, { ...graph.settings, ...settings });
  expect(result.errors).toEqual([]);
  return { nodes, edges: graph.edges, settings: graph.settings, result };
}

function expectSeries(result: ReturnType<typeof simulate>, expected: Expected, tolerance: number) {
  const byTime = new Map(result.points.map((point) => [point.time, point.values]));
  for (const [label, samples] of expected) {
    const key = normalizeIdentifier(label);
    for (const [time, vensim] of samples) {
      const value = byTime.get(time)?.[key];
      expect(value, `${label} at t=${time}`).toBeDefined();
      expect(Math.abs(value! - vensim) / Math.max(Math.abs(vensim), 1e-9), `${label} at t=${time}: engine ${value} vs Vensim ${vensim}`).toBeLessThan(tolerance);
    }
  }
}

describe("Vensim PLE reference runs of the course models", () => {
  it("deer: INTEG, WITH LOOKUP and a carrying-capacity loop over 20 years at TIME STEP 1", () => {
    const { result } = runFixture("deer");
    expect(result.points).toHaveLength(21);
    expectSeries(result, [
    ["actual death fraction", [[0, 0.205], [1, 0.206475], [5, 0.217936], [10, 0.277385], [13, 0.464231], [15, 0.499998], [20, 0.5]]],
    ["birth rate", [[0, 50.0], [1, 64.75], [5, 179.359], [10, 586.925], [13, 964.231], [15, 999.998], [20, 1000.0]]],
    ["death rate", [[0, 20.5], [1, 26.7385], [5, 78.1777], [10, 325.608], [13, 895.251], [15, 999.995], [20, 1000.0]]],
    ["deer", [[0, 100.0], [1, 129.5], [5, 358.719], [10, 1173.85], [13, 1928.46], [15, 2000.0], [20, 2000.0]]],
    ["effect of carry capacity", [[0, 0.5125], [1, 0.516187], [5, 0.54484], [10, 0.693462], [13, 1.16058], [15, 1.25], [20, 1.25]]],
    ], 1e-5);
  });

  it("recycler: STEP, a lookup, four stocks and a stock initialised from an expression at TIME STEP 1/16", () => {
    const { result } = runFixture("recycler");
    expect(result.points).toHaveLength(321);
    // The STEP at month 3 switches exactly on the grid point, as in Vensim.
    expectSeries(result, [
    ["PIF incentive", [[0, 1.0], [1, 1.0], [2.9375, 1.0], [3, 0.5], [5, 0.5], [10, 0.5], [15, 0.5], [20, 0.5]]],
    ["non-recyclers", [[0, 9980.0], [1, 9958.67], [2.9375, 9856.56], [3, 9850.95], [5, 9568.09], [10, 6935.88], [15, 2718.33], [20, 996.576]]],
    ["adopters", [[0, 20.0], [1, 34.7859], [2.9375, 106.479], [3, 110.427], [5, 232.592], [10, 1249.99], [15, 1505.13], [20, 621.086]]],
    ["adoption rate", [[0, 15.968], [1, 28.7572], [2.9375, 89.7898], [3, 93.1123], [5, 208.551], [10, 894.904], [15, 578.555], [20, 183.175]]],
    ["commited rate", [[0, 1.0], [1, 1.7393], [2.9375, 5.32396], [3, 11.0427], [5, 23.2592], [10, 124.999], [15, 150.513], [20, 62.1086]]],
    ["committed recyclers", [[0, 0.0], [1, 1.30971], [2.9375, 7.3913], [3, 7.72405], [5, 39.8634], [10, 362.825], [15, 1155.31], [20, 1676.47]]],
    ["disengaged population", [[0, 0.0], [1, 5.23885], [2.9375, 29.5652], [3, 30.8962], [5, 159.454], [10, 1451.3], [15, 4621.24], [20, 6705.87]]],
    ["disengagement rate", [[0, 4.0], [1, 6.95719], [2.9375, 21.2958], [3, 44.1709], [5, 93.037], [10, 499.996], [15, 602.051], [20, 248.434]]],
    ["recycler fraction", [[0, 0.002], [1, 0.00360956], [2.9375, 0.0113871], [3, 0.0118151], [5, 0.0272456], [10, 0.161282], [15, 0.266044], [20, 0.229755]]],
    ], 1e-5);
  });

  it("population: INITIAL TIME 400, MIN and two lookups over 25 600 Euler steps", () => {
    const { result } = runFixture("population");
    expect(result.points).toHaveLength(25_601);
    expectSeries(result, [
    ["Population", [[400, 24.0], [401, 24.1203], [600, 65.2286], [800, 177.282], [1000, 481.827], [1147, 1004.72], [1200, 1309.54], [1400, 3559.13], [1600, 6729.49], [1800, 1316.95], [2000, 245.34]]],
    ["actual number of trees available per person per year", [[400, 0.5], [401, 0.5], [600, 0.5], [800, 0.5], [1000, 0.5], [1147, 0.5], [1200, 0.5], [1400, 0.5], [1600, 0.0522682], [1800, 1.19373e-05], [2000, 2.86392e-09]]],
    ["birth rate", [[400, 1.728], [401, 1.73666], [600, 4.69646], [800, 12.7643], [1000, 34.6915], [1147, 72.3402], [1200, 94.2865], [1400, 256.257], [1600, 484.524], [1800, 94.8207], [2000, 17.6645]]],
    ["death rate", [[400, 1.608], [401, 1.61606], [600, 4.37031], [800, 11.8779], [1000, 32.2824], [1147, 67.3166], [1200, 87.7389], [1400, 238.462], [1600, 526.911], [1800, 105.882], [2000, 19.7254]]],
    ["effect of tree supply on consumption", [[400, 1.0], [401, 1.0], [600, 1.0], [800, 1.0], [1000, 1.0], [1147, 1.0], [1200, 1.0], [1400, 1.0], [1600, 0.104536], [1800, 2.38745e-05], [2000, 5.72785e-09]]],
    ["trees", [[400, 40000.0], [401, 39999.4], [600, 39793.9], [800, 39233.6], [1000, 37710.9], [1147, 35096.4], [1200, 33572.3], [1400, 22324.3], [1600, 351.739], [1800, 0.0157208], [2000, 7.02636e-07]]],
    ], 1e-4);
  });

  it("thu flu: Simulate, a SyntheSim slider and Sensitivity2All match Vensim PLE (STEP run in Vensim as an on-grid lookup)", () => {
    // Vensim ran thu-flu.mdl with STEP(0.2, 2.5) replaced by WITH LOOKUP(Time, ((0,0),(2.49,0),(2.5,0.2),(6,0.2))), identical on the 1/16 grid.
    const { nodes, edges, settings, result } = runFixture("thu-flu");
    expect(result.points).toHaveLength(97);
    expectSeries(result, [["INFECTED", [[0.0625, 1.19614], [0.5, 3.98134], [1, 14.1755], [2, 98.317], [2.4375, 149.935], [2.5, 155.7], [3, 135.446], [4, 83.8176], [5, 41.7881], [6, 22.3824]]]], 1e-5);

    // SyntheSim: the same two sliders and ranges; Recovery duration dragged to 0.82609 (19/23).
    const overrides = initialOverrides(nodes, edges);
    expect(overrides).toEqual({ recovery_duration: 0.3, total_population: 600 });
    expect([sliderRange(0.3), sliderRange(600)].map(({ min, max }) => [min, max])).toEqual([[-1, 2], [-1000, 2000]]);
    const live = runSynthesim(nodes, edges, settings, { ...overrides, recovery_duration: 19 / 23 });
    for (const [time, vensim] of [[0.0625, 1.32881], [0.5, 9.23737], [1, 71.6851], [2, 450.544], [2.5, 462.912], [3, 427.287], [4, 388.751], [6, 348.41]] as Array<[number, number]>) {
      expect(Math.abs(live.series.infected[live.times.indexOf(time)] - vensim) / vensim, `slider INFECTED at t=${time}`).toBeLessThan(1e-5);
    }

    // Sensitivity2All on INFECTED, Vensim's tornado values (−10 %, +10 %).
    const tornado = runSensitivity2All(nodes, edges, settings, "infected");
    if (!("rows" in tornado)) throw new Error(tornado.errors.join());
    const vensim: Record<string, Record<"mad" | "sse" | "variance" | "payoffIntegrated" | "payoffFinal", [number, number]>> = {
      total_population: { mad: [37.9792, 30.7918], sse: [209477, 141761], variance: [2823.65, -1702.18], payoffIntegrated: [58.666, -47.5637], payoffFinal: [95.8353, -58.9635] },
      recovery_duration: { mad: [26.9223, 27.2694], sse: [101590, 97105.9], variance: [-1425.04, 1619.43], payoffIntegrated: [-41.5865, 42.1226], payoffFinal: [-66.9235, 100.333] },
    };
    for (const row of tornado.rows) {
      for (const [display, [minus, plus]] of Object.entries(vensim[row.id])) {
        const key = display as keyof (typeof vensim)[string];
        expect(Math.abs(row.minus.metrics[key] - minus) / Math.abs(minus), `${row.id} −10% ${display}`).toBeLessThan(1e-5);
        expect(Math.abs(row.plus.metrics[key] - plus) / Math.abs(plus), `${row.id} +10% ${display}`).toBeLessThan(1e-5);
      }
    }
  });

  it("a slider change reproduces Vensim's run of the edited constant (deer, birth fraction 0.6)", () => {
    const { nodes, edges, settings } = runFixture("deer");
    const overrides = initialOverrides(nodes, edges);
    expect(Object.keys(overrides).sort()).toEqual(["birth_fraction", "carrying_capacity", "normal_death_fraction"]);
    const live = runSynthesim(nodes, edges, settings, { ...overrides, birth_fraction: 0.6 });
    expect(live.errors).toEqual([]);
    const at = (time: number) => live.series.deer[live.times.indexOf(time)];
    for (const [time, vensim] of [[0, 100], [1, 139.5], [2, 194.327], [3, 270.17], [4, 374.588], [5, 517.407], [6, 710.985], [7, 970.104]] as Array<[number, number]>) {
      expect(Math.abs(at(time) - vensim) / vensim).toBeLessThan(1e-5);
    }
  });
});
