import { describe, expect, it } from "vitest";
import thuFluFile from "../../thu-flu-sfd.json";
import { CANVAS_CENTER, GRID_SIZE, centerModelOnCanvas, getModelCenter } from "./canvas";

describe("centring a model on the canvas", () => {
  it("uses the canvas centre for an empty model", () => {
    expect(getModelCenter([])).toEqual(CANVAS_CENTER);
    expect(centerModelOnCanvas([])).toEqual([]);
  });

  it("moves an imported top-left model to the middle without changing its layout", () => {
    const nodes = thuFluFile.nodes.map(({ id, x, y }) => ({ id, x, y }));
    const centred = centerModelOnCanvas(nodes);
    const center = getModelCenter(centred);
    expect(Math.abs(center.x - CANVAS_CENTER.x)).toBeLessThanOrEqual(GRID_SIZE / 2);
    expect(Math.abs(center.y - CANVAS_CENTER.y)).toBeLessThanOrEqual(GRID_SIZE / 2);
    const dx = centred[0].x - nodes[0].x;
    const dy = centred[0].y - nodes[0].y;
    expect(dx % GRID_SIZE).toBe(0);
    expect(dy % GRID_SIZE).toBe(0);
    centred.forEach((node, index) => expect({ x: node.x - nodes[index].x, y: node.y - nodes[index].y }).toEqual({ x: dx, y: dy }));
  });

  it("leaves a model that is already centred untouched", () => {
    const nodes = [{ x: CANVAS_CENTER.x - 100, y: CANVAS_CENTER.y }, { x: CANVAS_CENTER.x + 100, y: CANVAS_CENTER.y }];
    expect(centerModelOnCanvas(nodes)).toBe(nodes);
  });

  it("centres a single node on the nearest grid point", () => {
    expect(centerModelOnCanvas([{ x: 13, y: 7 }])).toEqual([{ x: 13 + Math.round((CANVAS_CENTER.x - 13) / GRID_SIZE) * GRID_SIZE, y: 7 + Math.round((CANVAS_CENTER.y - 7) / GRID_SIZE) * GRID_SIZE }]);
  });

  it("keeps every other node field and never mutates the input", () => {
    const nodes = [{ id: "loop", kind: "loop", x: 100, y: 100, loopSize: 64, label: "R1" }, { id: "s", kind: "stock", x: 300, y: 260, label: "S" }];
    const before = JSON.parse(JSON.stringify(nodes));
    const centred = centerModelOnCanvas(nodes);
    expect(nodes).toEqual(before);
    expect(centred.map(({ x: _x, y: _y, ...rest }) => rest)).toEqual(before.map(({ x: _x, y: _y, ...rest }: Record<string, unknown>) => rest));
  });

  it("uses the box around the nodes, not their average", () => {
    expect(getModelCenter([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 100, y: 40 }])).toEqual({ x: 50, y: 20 });
  });
});
