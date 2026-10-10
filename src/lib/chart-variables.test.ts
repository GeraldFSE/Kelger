import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { buildStockChartLines } from "@/components/studio/simulation-chart";
import { chartValues, chartVariableOptions, defaultChartSelection } from "@/lib/chart-variables";
import { parseSessionFile } from "@/lib/session-file";
import { simulate } from "@/lib/simulation";

const thuFlu = parseSessionFile(JSON.parse(readFileSync(fileURLToPath(new URL("../../thu-flu-sfd.json", import.meta.url)), "utf8")));
if (!thuFlu.ok) throw new Error(thuFlu.error);
const { nodes, edges } = thuFlu.value;
const run = simulate(nodes.map(({ units: _units, ...node }) => node), edges, { finalTime: 6, timeStep: 0.0625, timeUnit: "month" });

describe("choosing what the results graph shows", () => {
  it("offers every stock, flow and variable on the diagram, never hidden variables or loop markers", () => {
    const options = chartVariableOptions(nodes, edges);
    expect(options.map((option) => `${option.kind}:${option.label}`)).toEqual([
      "stock:INFECTED", "stock:SUSCEPTIBLE",
      "flow:Infection rate", "flow:Recovery rate",
      "variable:Average contacts", "variable:Policy 1 Effect of mask wearing on average contacts", "variable:Policy 2 Effect of mask wearing on transmission coefficient",
      "variable:Proability of meeting infected", "variable:Recovery duration", "variable:Total Population", "variable:Transmission Co-efficient",
    ]);
    expect(defaultChartSelection(options)).toEqual(["infected", "susceptible"]);
  });

  it("reads any variable's values from a run, matching the engine", () => {
    const byLabel = (label: string) => chartVariableOptions(nodes, edges).find((option) => option.label === label)!;
    expect(chartValues(run, byLabel("INFECTED"))!.at(-1)).toBeCloseTo(22.3824, 3);
    expect(chartValues(run, byLabel("Infection rate"))!.at(-1)).toBeCloseTo(61.5039, 3);
    const contacts = chartValues(run, byLabel("Average contacts"))!;
    expect(contacts).toHaveLength(run.points.length);
    expect([contacts[0], contacts.at(-1)]).toEqual([10, 8]); // Policy 1 cuts contacts by 20 % from month 2.5
    expect(chartValues(run, { id: "nope", label: "Nope" })).toBeNull();
  });

  it("draws exactly the chosen variables, one colour each across runs", () => {
    const options = chartVariableOptions(nodes, edges);
    const chosen = ["Average contacts", "INFECTED"].map((label) => options.find((option) => option.label === label)!);
    const lines = buildStockChartLines([{ ...run, variantLabel: "Base", runId: "a" }, { ...run, variantLabel: "Again", runId: "b" }], chosen);
    expect(lines.map((line) => line.series.label)).toEqual(["Average contacts", "INFECTED", "Average contacts", "INFECTED"]);
    expect(lines[0].color).toBe(lines[2].color);
    expect(lines[0].color).not.toBe(lines[1].color);
    expect(lines[0].series.units).toBe("Contacts/Month");
    // Without a choice the graph keeps its old behaviour: every stock.
    expect(buildStockChartLines([{ ...run, variantLabel: "Base" }]).map((line) => line.series.label)).toEqual(["INFECTED", "SUSCEPTIBLE"]);
  });
});
