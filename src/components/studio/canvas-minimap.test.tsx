// @vitest-environment jsdom
import { useEffect } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { ReactFlowProvider, useStoreApi } from "@xyflow/react";
import { afterEach, describe, expect, it } from "vitest";

import { CanvasMiniMap } from "@/components/studio/canvas-minimap";
import { CANVAS_HEIGHT, CANVAS_WIDTH } from "@/lib/canvas";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { getNodeLayout } from "@/lib/node-layout";

afterEach(cleanup);

const stock: GraphNode = { id: "deer", label: "Deer", kind: "stock", x: 2600, y: 1700, detail: "" };
const rate: GraphNode = { id: "births", label: "Births", kind: "variable", x: 2400, y: 1500, detail: "" };
const loop: GraphNode = { id: "r1", label: "R1", kind: "loop", x: 2500, y: 1600, detail: "", loopSize: 64 };
const cloud: GraphNode = { id: "source", label: "Source", kind: "cloud", x: 2200, y: 1700, detail: "" };
const edges: GraphEdge[] = [
  { id: "inflow", from: "source", to: "deer", kind: "flow" },
  { id: "link", from: "births", to: "deer", kind: "causal" },
  // Information arrows use edge IDs at either end and resolve to valve positions.
  { id: "into-flow", from: "births", to: "inflow", kind: "causal" },
  { id: "from-flow", from: "inflow", to: "births", kind: "causal" },
];

let setViewport: (transform: [number, number, number], width: number, height: number) => void = () => {};
function ViewportControl() {
  const store = useStoreApi();
  useEffect(() => {
    setViewport = (transform, width, height) => store.setState({ transform, width, height });
  }, [store]);
  return null;
}

function renderMap(nodes: GraphNode[] = [stock, rate, loop, cloud]) {
  const view = render(
    <ReactFlowProvider>
      <ViewportControl />
      <CanvasMiniMap nodes={nodes} edges={edges} />
    </ReactFlowProvider>,
  );
  const svg = view.container.querySelector<SVGSVGElement>(".canvas-minimap svg")!;
  const frame = () => ["x", "y", "width", "height"].map((name) => Number(svg.querySelector(".canvas-minimap-view")!.getAttribute(name)));
  const shapes = () => [...svg.querySelectorAll(".react-flow__minimap-node")].map((shape) => shape.outerHTML);
  return { svg, frame, shapes };
}

describe("fixed-scale canvas overview", () => {
  it("always shows the whole canvas, whatever the zoom", () => {
    const { svg, shapes } = renderMap();
    act(() => setViewport([0, 0, 1], 1024, 768));
    const atStart = shapes();
    expect(svg.getAttribute("viewBox")).toBe(`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`);
    act(() => setViewport([-1293.56, -796.556, 0.694444], 1024, 768));
    expect(svg.getAttribute("viewBox")).toBe(`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`);
    act(() => setViewport([-4000, -2400, 1.6], 1024, 768));
    expect(shapes()).toEqual(atStart);
  });

  it("outlines exactly the visible part of the canvas", () => {
    const { frame } = renderMap();
    act(() => setViewport([-2088, -1316, 1], 1024, 768));
    expect(frame()).toEqual([2088, 1316, 1024, 768]);
    act(() => setViewport([-1044, -658, 0.5], 1024, 768));
    expect(frame()).toEqual([2088, 1316, 2048, 1536]);
  });

  it("draws each node at its canvas position and size, with loops as circles", () => {
    const { svg } = renderMap();
    const { width, height } = getNodeLayout(stock);
    const rect = [...svg.querySelectorAll("rect.react-flow__minimap-node")].find((shape) => Number(shape.getAttribute("x")) === stock.x - width / 2)!;
    expect(Number(rect.getAttribute("y"))).toBe(stock.y - height / 2);
    expect(Number(rect.getAttribute("width"))).toBe(width);
    const circle = svg.querySelector("circle.react-flow__minimap-node")!;
    expect([circle.getAttribute("cx"), circle.getAttribute("cy"), circle.getAttribute("r")].map(Number)).toEqual([loop.x, loop.y, getNodeLayout(loop).width / 2]);
    expect(svg.querySelectorAll(".react-flow__minimap-node")).toHaveLength(4);
  });

  it("draws flows and links, resolving arrows that end on a flow", () => {
    const { svg } = renderMap();
    expect(svg.querySelectorAll(".canvas-minimap-flow")).toHaveLength(1);
    expect(svg.querySelectorAll(".canvas-minimap-link")).toHaveLength(3);
    const flow = svg.querySelector(".canvas-minimap-flow")!;
    expect(["x1", "y1", "x2", "y2"].map((name) => Number(flow.getAttribute(name)))).toEqual([cloud.x, cloud.y, stock.x, stock.y]);
  });

  it("describes itself for assistive technology", () => {
    const { svg } = renderMap([]);
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toMatch(/whole canvas/);
  });
});
