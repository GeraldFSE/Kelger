import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSessionFile } from "./session-file";
import { simulateModel } from "./simulation";

describe("Haiphong dossier import", () => {
  it("imports and simulates 150 years with finite, nonnegative stocks and balanced accounting", () => {
    const parsed = parseSessionFile(JSON.parse(readFileSync("haiphong-hiv-sfd.json", "utf8")));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    const { nodes, edges } = parsed.value;
    const run = simulateModel(nodes, edges, 150, 1);
    expect(run.errors).toEqual([]);
    expect(run.warnings).toEqual([]);
    expect(run.points).toHaveLength(151);
    const stocks = run.series.filter((series) => series.kind === "stock");
    expect(stocks).toHaveLength(8);
    stocks.forEach((series) => series.values.forEach((value) => {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }));
    const sum = (i: number) => stocks.reduce((total, stock) => total + stock.values[i], 0);
    const values = (id: string) => run.series.find((series) => series.id === id)!.values;
    for (let i = 0; i < 150; i++) {
      const externalChange = values("births")[i] - values("general_deaths")[i] - values("pre_art_deaths")[i] - values("art_deaths")[i];
      expect(Math.abs(sum(i + 1) - sum(i) - externalChange)).toBeLessThan(0.000001);
    }
    console.info("Haiphong stock endpoints", stocks.map((series) => ({ stock: series.label, initial: series.values[0], year150: Math.round(series.values.at(-1)!) })));
  });
});
