// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SeriesComparison } from "@/lib/estimation";
import { CHART_COLORS } from "@/lib/simulation-chart-lines";
import { EstimationChart } from "./estimation-chart";

const comparison: SeriesComparison = {
  id: "tank-observed", target: { id: "tank", label: "Tank", kind: "stock", units: "people" }, measurement: "point", units: "people",
  times: [0, 1, 2, 3, 4], baseline: [0, 2, 4, 6, 8], fitted: [0, 4, 8, 12, 16], baselineRmse: 4, fittedRmse: 1, weight: 1, scale: 1,
  observations: [{ time: 1.125, value: 5.5, baseline: 2.25, fitted: 4.5 }, { time: 2.875, value: 12, baseline: 5.75, fitted: 11.5 }],
  trend: { method: "ordinary-least-squares", slope: 26 / 7, intercept: 8.75 - 52 / 7, origin: 2, valueAtOrigin: 8.75, start: 1.125, end: 2.875, observationRmse: 0, times: [1.125, 2, 2.875], values: [5.5, 8.75, 12] },
};
beforeEach(() => vi.stubGlobal("PointerEvent", MouseEvent));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function mount() {
  render(<EstimationChart comparison={comparison} timeUnit="month" />);
  const graph = screen.getByRole("img");
  vi.spyOn(graph, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 260, width: 640, height: 260, toJSON: () => ({}) });
  return graph;
}

it("shows the time, value and units when hovering any model curve, regression or original observation", () => {
  const graph = mount();
  const hover = (time: number, value: number) => fireEvent.pointerMove(graph, { clientX: 72 + time / 4 * 552, clientY: 226 - value / 16 * 210 });
  for (const [label, time, value] of [["Model (initial)", 1, 2], ["Model (estimated)", 1, 4], ["Observed", 2, 8.75], ["Observed", 1.125, 5.5]] as const) {
    hover(time, value);
    const tooltip = screen.getByRole("status");
    expect(within(tooltip).getByText(label)).toBeTruthy();
    expect(tooltip.textContent).toContain(`Time: ${time} month`);
    expect(tooltip.textContent).toContain(`Value: ${value} people`);
  }
  expect(screen.getByRole("status").textContent).toContain("Original observation");
  fireEvent.pointerLeave(graph);
  expect(screen.queryByRole("status")).toBeNull();
});

it("uses three solid lines in the Simulate palette and supports its zoom, pan, legend and keyboard controls", async () => {
  const graph = mount(), user = userEvent.setup();
  expect([...graph.querySelectorAll("path")].map(path => path.getAttribute("stroke"))).toEqual(CHART_COLORS.slice(0, 3));
  expect(graph.querySelector("[stroke-dasharray]")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Zoom into chart" }));
  await user.click(screen.getByRole("button", { name: "Pan chart later" }));
  fireEvent.pointerMove(graph, { clientX: 210, clientY: 121 });
  expect(screen.getByRole("status").textContent).toContain("Model (estimated)");
  expect(screen.getByRole("status").textContent).toContain("Time: 2 month");
  await user.click(screen.getByRole("button", { name: "Model (initial)" }));
  expect(graph.querySelector('path[aria-label="Model (initial)"]')).toBeNull();
  expect(screen.getByRole("button", { name: "Model (initial)" }).getAttribute("aria-pressed")).toBe("false");
  await user.click(screen.getByRole("button", { name: "Reset view" }));
  expect(graph.querySelectorAll("path")).toHaveLength(3);
  fireEvent.focus(screen.getByRole("button", { name: "Model (estimated)" }));
  expect(screen.getByRole("status").textContent).toContain("Time: 4 month");
  expect(screen.getByRole("status").textContent).toContain("Value: 16 people");
});

it("keeps hover coordinates aligned after dragging a zoomed chart", async () => {
  const graph = mount(), user = userEvent.setup();
  const capture = vi.fn(), release = vi.fn();
  Object.assign(graph, { setPointerCapture: capture, hasPointerCapture: () => true, releasePointerCapture: release });
  await user.click(screen.getByRole("button", { name: "Zoom into chart" }));
  fireEvent.pointerDown(graph, { button: 0, clientX: 300 });
  fireEvent.pointerMove(graph, { clientX: 162, clientY: 100 });
  expect(screen.queryByRole("status")).toBeNull();
  fireEvent.pointerUp(graph);
  expect(capture).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledTimes(1);
  fireEvent.pointerMove(graph, { clientX: 210, clientY: 121 });
  expect(screen.getByRole("status").textContent).toContain("Model (estimated)");
  expect(screen.getByRole("status").textContent).toContain("Time: 2 month");
  expect(screen.getByRole("status").textContent).toContain("Value: 8 people");
});
