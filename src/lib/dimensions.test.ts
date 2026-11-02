import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { checkModelDimensions, formatDimension, parseUnits, timeScaleFactor } from "@/lib/dimensions";
import { parseSessionFile } from "@/lib/session-file";
import { simulate } from "@/lib/simulation";
import { loadMdl } from "@/lib/vensim-mdl-fixture";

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

/**
 * Vensim PLE 10.4.0's Model > Units Check, run on `__fixtures__/vensim/units-check-{1,2}.mdl`
 * and Thu Flu (2026-10-10). Kelger must flag the same equations with the same severity.
 */
describe("matches Vensim's Units Check", () => {
  const fixture = (name: string) => loadMdl(readFileSync(fileURLToPath(new URL(`./__fixtures__/vensim/${name}.mdl`, import.meta.url)), "utf8"));
  const verdicts = (name: string) => {
    const graph = fixture(name);
    const issues = checkModelDimensions(graph.nodes, graph.edges, graph.settings.timeUnit);
    // Vensim's "Error in units" entries are Kelger's mismatches, its warnings are the lookup notes; both are reported without stopping a run.
    const labels = (kind: "mismatch" | "lookup") => issues.filter((issue) => issue.kind === kind).map((issue) => issue.message.split(":")[0]).sort();
    expect(issues.filter((issue) => issue.kind === "mismatch" || issue.kind === "lookup").every((issue) => issue.severity === "warning")).toBe(true);
    return { errors: labels("mismatch"), warnings: labels("lookup"), issues };
  };

  it("round 1: bare numbers in products, plurals, mixed sums, stock units and lookups on dimensioned inputs", () => {
    const { errors, warnings } = verdicts("units-check-1");
    expect(errors).toEqual(["A literal product", "C literal quotient", "D plural", "G month plural", "H mixed sum", "I wrong product", "N time in sum", "Stock X"]);
    expect(warnings).toEqual(["J lookup on time", "K lookup wrong input"]);
  });

  it("round 2: parenthesised units, powers, 1 and dimensionless pass; a bare number stays dimensionless in a quotient", () => {
    const { errors, warnings } = verdicts("units-check-2");
    expect(errors).toEqual(["AC literal over var wrong", "X sum then literal quotient"]);
    expect(warnings).toEqual([]);
  });

  it("explains a mismatch with the derived and declared units", () => {
    const messages = verdicts("units-check-1").issues.map((issue) => issue.message);
    expect(messages).toContain("A literal product: the equation works out to dmnl, but the units are Contacts/Month.");
    expect(messages).toContain("D plural: the equation works out to contact, but the units are Contacts.");
    expect(messages).toContain("Stock X: the flows into Stock X work out to people, but Stock X needs People/month.");
  });

  it("Thu Flu: the bare 10 and 0.65 make Average contacts and Transmission Co-efficient dimensionless, and Policy 2's lookup reads Time", () => {
    // Vensim reported Transmission Co-efficient and the Policy 2 lookup warning; this install could not load STEP, so it skipped Average contacts (same rule as A literal product).
    const loaded = parseSessionFile(JSON.parse(readFileSync(fileURLToPath(new URL("../../thu-flu-sfd.json", import.meta.url)), "utf8")));
    if (!loaded.ok) throw new Error(loaded.error);
    const issues = checkModelDimensions(loaded.value.nodes, loaded.value.edges, "month");
    expect(issues.filter((issue) => issue.kind === "mismatch").map((issue) => issue.message)).toEqual([
      "Average contacts: the equation works out to dmnl, but the units are Contacts/Month.",
      "Transmission Co-efficient: the equation works out to dmnl, but the units are 1/Contacts.",
    ]);
    expect(issues.filter((issue) => issue.kind === "lookup").map((issue) => issue.message)).toEqual([
      "Policy 2 Effect of mask wearing on transmission coefficient: the lookup reads an input in month; lookups usually take a dimensionless input (Vensim warns about this too).",
    ]);
    const settings = { finalTime: 6, timeStep: 0.0625, timeUnit: "month" };
    // Like Vensim, Thu Flu still simulates; the two mismatches travel with the run as notes.
    const run = simulate(loaded.value.nodes, loaded.value.edges, settings);
    expect(run.errors).toEqual([]);
    expect(run.warnings.filter((warning) => warning.includes("works out to dmnl"))).toHaveLength(2);
  });
});

describe("checkModelDimensions rules", () => {
  const node = (id: string, units: string | undefined, equation?: string, kind: "variable" | "stock" = "variable") => ({ id, label: id, kind, x: 0, y: 0, detail: "", ...(units ? { units } : {}), ...(equation ? { equation } : {}) });
  // Everything the check reports apart from missing units: mismatches (warnings, as in Vensim) and unreadable units (errors).
  const errorsOf = (nodes: ReturnType<typeof node>[], timeUnit = "year") => checkModelDimensions(nodes, [], timeUnit).filter((issue) => issue.kind === "mismatch" || issue.severity === "error").map((issue) => issue.message);
  const people = node("Population", "people", "100");
  const rate = node("Fraction", "1/year", "0.1");

  it("checks dollars per person per year with a parenthesised denominator", () => {
    expect(parseUnits("dollar/(people*year)")).toEqual({ dollar: 1, people: -1, year: -1 });
    expect(parseUnits(" DOLLAR / ( People * YEAR ) ")).toEqual(parseUnits("dollar/people/year"));
    const cost = node("CostPerPerson", "dollar/(people*year)", "100");
    expect(checkModelDimensions([
      people,
      cost,
      node("AnnualCost", "dollar/year", "Population * CostPerPerson"),
      node("RecoveredCost", "dollar/(people*year)", "AnnualCost / Population"),
    ], [], "year")).toEqual([]);
    expect(errorsOf([people, cost, node("WrongCost", "dollar", "Population * CostPerPerson")])).toEqual([
      "WrongCost: the equation works out to dollar/year, but the units are dollar.",
    ]);
  });

  it.each(["dmnl", "DMNL", "Dmnl", "dMnL", "  DmNl  "])("treats %j as dimensionless throughout the units check", (spelling) => {
    expect(parseUnits(spelling)).toEqual({});
    expect(parseUnits(`${spelling}/YEAR`)).toEqual({ year: -1 });
    expect(parseUnits(`People * (${spelling})`)).toEqual({ people: 1 });
    const fraction = node("Share", spelling, "0.2");
    expect(checkModelDimensions([
      people,
      fraction,
      node("Affected", "People", "Population * Share"),
      node("AnnualFraction", `${spelling}/year`, "0.1"),
      node("AnnualCount", "people/year", "Population * AnnualFraction"),
    ], [], "year")).toEqual([]);
    // Case-insensitivity must not hide a real dimensional mismatch.
    expect(errorsOf([people, node("Wrong", spelling, "Population")])).toHaveLength(1);
  });

  it("lets a bare number take its context in a sum but keeps it dimensionless in a product or quotient", () => {
    expect(errorsOf([people, node("More", "people", "Population + 5")])).toEqual([]);
    expect(errorsOf([people, node("Births", "people/year", "Population * 0.1")])).toEqual(["Births: the equation works out to people, but the units are people/year."]);
    expect(errorsOf([people, rate, node("Births", "people/year", "Population * Fraction")])).toEqual([]);
  });

  it("reports dmnl = 1/year × people: the right-hand side is people/year", () => {
    expect(errorsOf([people, rate, node("Share", "dmnl", "Fraction * Population")])).toEqual(["Share: the equation works out to people/year, but the units are dmnl."]);
  });

  it("refuses to add or compare different units", () => {
    expect(errorsOf([people, node("Cash", "dollar", "5"), node("Mix", "people", "Population + Cash")])).toEqual(["Mix: cannot combine people with dollar in this equation."]);
    expect(errorsOf([people, node("Cash", "dollar", "5"), node("Test", "dmnl", "IF THEN ELSE(Population > Cash, 1, 0)")])).toEqual(["Test: cannot combine people with dollar in this equation."]);
  });

  it("checks a stock's INTEG equation as stock units per time", () => {
    expect(errorsOf([node("Rabbits", "rabbit", "Births", "stock"), node("Births", "rabbit/day", "5")], "day")).toEqual([]);
    expect(errorsOf([node("Rabbits", "rabbit", "Births", "stock"), node("Births", "rabbit", "5")], "day")).toEqual(["Rabbits: the flows into Rabbits work out to rabbit, but Rabbits needs rabbit/day."]);
  });

  it("keeps missing units as a warning and unparseable units as an error", () => {
    const issues = checkModelDimensions([people, node("Births", undefined, "Population * 2")], [], "year");
    expect(issues.map((issue) => issue.severity)).toEqual(["warning"]);
    expect(errorsOf([node("Odd", "people//year", "1")])).toEqual(["Odd: Invalid units"]);
    expect(errorsOf([node("Odd", "people/(year", "1")])).toEqual(["Odd: Invalid units: unbalanced parentheses"]);
  });

  it("parses units exactly, like Vensim: case-insensitive, no plural folding, parentheses and powers", () => {
    expect(parseUnits("People/(Month*Contact)")).toEqual({ people: 1, month: -1, contact: -1 });
    expect(parseUnits("1/(Month*Month)")).toEqual(parseUnits("Month^-2"));
    expect(parseUnits("Contact^2")).toEqual({ contact: 2 });
    expect(parseUnits("Contacts")).not.toEqual(parseUnits("Contact"));
    expect(parseUnits("Months")).toEqual({ months: 1 });
    expect(parseUnits("PEOPLE")).toEqual(parseUnits("people"));
    for (const word of ["1", "dmnl", "Dmnl", "dimensionless"]) expect(parseUnits(word)).toEqual({});
  });

  it("writes derived units the way learners declare them", () => {
    expect(formatDimension({})).toBe("dmnl");
    expect(formatDimension({ people: 1, month: -1 })).toBe("people/month");
    expect(formatDimension({ contact: -1 })).toBe("1/contact");
    expect(formatDimension({ kg: 1, day: -2 })).toBe("kg/day^2");
  });
});
