// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { runEstimation, type EstimationInput } from "./estimation";
import { createEstimationGraphSvg } from "./estimation-graph-export";

function fit(interval = false, regression = false) {
  const input: EstimationInput = {
    snapshot: {
      revision: 7,
      settings: { initialTime: 0, finalTime: 4, timeStep: 0.25, savePer: 0.25, timeUnit: "month" },
      nodes: [
        { id: "tank", label: "Tank", kind: "stock", initialValue: 0, units: "people", x: 0, y: 0, detail: "" },
        { id: "source", label: "Source", kind: "cloud", x: 0, y: 0, detail: "" },
        { id: "rate", label: "Rate", kind: "variable", equation: "2", units: "people/month", x: 0, y: 0, detail: "" },
      ],
      edges: [
        { id: "flow", label: "Inflow", kind: "flow", from: "source", to: "tank", equation: "Rate", units: "people/month" },
        { id: "link", from: "rate", to: "flow" },
      ],
    },
    setup: {
      ...(regression ? { fitTarget: "linear-trend-v1" as const } : {}),
      series: [{ id: "s", targetId: interval ? "flow" : "tank", measurement: interval ? "total" : "point", units: "people", weight: "1", scale: "",
        rows: interval ? [{ time: "1", end: "3", value: "8" }] : [0.375, 1.125, 2.25].map(time => ({ time: String(time), end: "", value: String(time * 4) })) }],
      parameters: [{ id: "rate", start: 2, min: 0, max: 10 }], options: {},
    },
  };
  const result = runEstimation(input);
  expect(result.status).toBe("converged");
  return { comparison: result.comparisons[0], context: { timeUnit: result.snapshot.settings.timeUnit, modelRevision: result.snapshot.revision, occurredAt: result.occurredAt } };
}

function parse(svg: string) {
  const document = new DOMParser().parseFromString(svg, "image/svg+xml");
  expect(document.querySelector("parsererror")).toBeNull();
  expect(document.documentElement.tagName).toBe("svg");
  return document;
}

describe("estimation graph SVG export", () => {
  it("exports three regression comparison curves with original points and no trend extrapolation", () => {
    const { comparison, context } = fit(false, true);
    const document = parse(createEstimationGraphSvg(comparison, context));
    expect(document.querySelectorAll("path")).toHaveLength(3);
    expect([...document.querySelectorAll("path")].map(path => path.getAttribute("stroke"))).toEqual(["#2563eb", "#d97706", "#059669"]);
    expect(document.querySelector("[stroke-dasharray]")).toBeNull();
    expect(document.querySelector('path[aria-label="Model (initial)"]')).not.toBeNull();
    expect(document.querySelector('path[aria-label="Model (estimated)"]')).not.toBeNull();
    const path = document.querySelector('path[aria-label="Observed"]')!;
    expect(path.getAttribute("d")).toMatch(/^M168.75,/);
    expect(path.getAttribute("d")).toMatch(/L562.5,[\d.]+$/);
    expect(path.getAttribute("d")?.split(" ")).toHaveLength(9);
    expect(document.querySelectorAll('g[aria-label="Observed data"] circle')).toHaveLength(3);
    expect(document.documentElement.textContent).toContain("RMSE against observed trend");
    expect(document.documentElement.textContent).toContain("Observed: y = 4 × time");
  });
  it("exports real fitted model-grid curves and original irregular observations with run provenance", () => {
    const { comparison, context } = fit();
    const svg = createEstimationGraphSvg(comparison, context), document = parse(svg);
    for (const name of ["Baseline", "Fitted"]) {
      const path = document.querySelector(`path[aria-label="${name}"]`)!;
      expect(path.getAttribute("d")?.split(" ")).toHaveLength(17);
      expect(path.getAttribute("d")).toMatch(/^M90,/);
      expect(path.getAttribute("d")).toMatch(/L930,[\d.]+$/);
    }
    expect(document.querySelector('path[aria-label="Baseline"]')?.getAttribute("stroke")).toBe("#2563eb");
    expect(document.querySelector('path[aria-label="Baseline"]')?.getAttribute("stroke-dasharray")).toBeNull();
    const observed = document.querySelectorAll('g[aria-label="Observed data"] circle');
    expect(observed).toHaveLength(3);
    expect(observed[1].getAttribute("cx")).toBe("326.25");
    expect(observed[1].textContent).toContain("1.125: observed 4.5, baseline 2.25, fitted 4.5");
    for (const text of ["Tank", "people", "Time (month)", "Revision 7", context.occurredAt, "RMSE", "Observed", "Baseline", "Fitted"]) expect(document.documentElement.textContent).toContain(text);
    expect(document.querySelector("script, foreignObject, image")).toBeNull();
    expect(svg).not.toMatch(/NaN|Infinity/);
  });

  it("retains legacy interval total semantics instead of exporting instantaneous rates as totals", () => {
    const { comparison, context } = fit(true);
    const document = parse(createEstimationGraphSvg(comparison, context));
    expect(document.querySelector("path")).toBeNull();
    const baseline = document.querySelector('line[aria-label="Baseline interval"]')!;
    const fitted = document.querySelector('line[aria-label="Fitted interval"]')!;
    expect(baseline.getAttribute("x1")).toBe("300");
    expect(baseline.getAttribute("x2")).toBe("720");
    expect(baseline.getAttribute("y1")).toBe(baseline.getAttribute("y2"));
    expect(fitted.getAttribute("y1")).not.toBe(baseline.getAttribute("y1"));
    expect(document.querySelector('g[aria-label="Observed data"] circle')?.getAttribute("cx")).toBe("510");
    expect(document.documentElement.textContent).toContain("Interval totals");
  });

  it("escapes labels and units as text while keeping large positive and negative data finite", () => {
    const { comparison, context } = fit();
    comparison.target.label = '<script>alert("test")</script> & Tank';
    comparison.units = 'people <& "units"';
    comparison.baseline = comparison.baseline.map((_, index) => index % 2 ? -1e308 : 1e308);
    const svg = createEstimationGraphSvg(comparison, { ...context, timeUnit: '<image href="bad"/>' }), document = parse(svg);
    expect(document.querySelector("title")?.textContent).toContain(comparison.target.label);
    expect(document.documentElement.textContent).toContain(comparison.units);
    expect(document.querySelector("script, image")).toBeNull();
    expect(svg).not.toMatch(/NaN|Infinity/);
  });

  it("rejects missing or non-finite graph samples with a useful recovery message", () => {
    const { comparison, context } = fit();
    for (const invalid of [{ ...comparison, times: [] }, { ...comparison, fitted: [1] }, { ...comparison, baseline: comparison.baseline.map(() => NaN) }, { ...comparison, observations: [{ time: Infinity, value: 1, baseline: 1 }] }]) {
      expect(() => createEstimationGraphSvg(invalid, context)).toThrow(/Run estimation again/);
    }
  });
});
