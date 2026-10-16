// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { chartVariableOptions } from "@/lib/chart-variables";
import { simulate } from "@/lib/simulation";
import { createSimulationRun } from "@/lib/simulation-runs";
import { SimulationChart } from "./simulation-chart";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function graph() {
  const nodes = [
    { id: "a", label: "Tank A", kind: "stock" as const, initialValue: 10, units: "people", x: 0, y: 0, detail: "" },
    { id: "b", label: "Tank B", kind: "stock" as const, initialValue: 0, units: "people", x: 0, y: 0, detail: "" },
  ];
  const edges = [{ id: "flow", label: "Transfer", kind: "flow" as const, from: "a", to: "b", equation: "1", units: "people/month" }];
  const result = simulate(nodes, edges, { initialTime: 0, finalTime: 2, timeStep: 0.5, savePer: 0.5, timeUnit: "month" });
  expect(result.errors).toEqual([]);
  return { run: createSimulationRun(result, {}, { modelRevision: 7, nodes, occurredAt: "2026-10-16T12:00:00Z" }), variables: chartVariableOptions(nodes, edges), title: "Transfer model" };
}

it("saves the last successful Simulate SVG below the chart with selected variables and the full range after zooming", async () => {
  const source = graph(), user = userEvent.setup();
  const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:simulation");
  vi.stubGlobal("URL", class extends URL { static createObjectURL = createObjectURL; static revokeObjectURL = vi.fn(); });
  vi.stubGlobal("Blob", NodeBlob);
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  render(<SimulationChart runs={[source.run]} playbackTime={2} variables={[source.variables.find(variable => variable.id === "b")!]} exportGraph={source} />);
  await user.click(screen.getByRole("button", { name: "Zoom into chart" }));
  const save = screen.getByRole("button", { name: "Save graph (SVG)" });
  expect(save.closest(".estimation-actions")?.previousElementSibling?.classList.contains("stock-chart")).toBe(true);
  await user.click(save);
  expect((download.mock.contexts[0] as HTMLAnchorElement).download).toBe("simulation-run.svg");
  const blob = createObjectURL.mock.calls[0][0] as unknown as NodeBlob;
  expect(blob.type).toBe("image/svg+xml");
  const svg = new DOMParser().parseFromString(await blob.text(), "image/svg+xml");
  expect(svg.querySelector("parsererror")).toBeNull();
  const path = svg.querySelector('path[aria-label="Tank B"]')!;
  expect(path.getAttribute("d")?.split(" ")).toHaveLength(5);
  expect(path.getAttribute("d")).toMatch(/^M90,/);
  expect(path.getAttribute("d")).toMatch(/L930,[\d.]+$/);
  expect(svg.querySelector('path[aria-label="Tank A"]')).toBeNull();
  expect(svg.documentElement.textContent).toContain("Revision 7");
});

it("retains Simulate hover behavior and disables saving without a successful run", () => {
  vi.stubGlobal("PointerEvent", MouseEvent);
  const source = graph();
  render(<SimulationChart runs={[source.run]} playbackTime={2} variables={[source.variables.find(variable => variable.id === "b")!]} exportGraph={null} />);
  const svg = screen.getByRole("img");
  vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 260, width: 640, height: 260, toJSON: () => ({}) });
  fireEvent.pointerMove(svg, { clientX: 210, clientY: 173.5 });
  expect(screen.getByRole("status").textContent).toContain("Tank B");
  expect(screen.getByRole("status").textContent).toContain("Time: 0.5 month");
  expect(screen.getByRole("status").textContent).toContain("Value: 0.5 people");
  expect((screen.getByRole("button", { name: "Save graph (SVG)" }) as HTMLButtonElement).disabled).toBe(true);
});
