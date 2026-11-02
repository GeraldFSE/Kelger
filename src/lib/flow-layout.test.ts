import { describe, expect, it } from "vitest";
import { FLOW_LANE_SPACING, flowLanes, getFlowLayout, getValveAdornment } from "./flow-layout";
import { CLOUD_SIZE, getNodeLayout } from "./node-layout";
import type { GraphNode } from "./demo-model";

const node = (x: number, y: number, kind: GraphNode["kind"] = "stock"): GraphNode => ({ id: `${x}-${y}`, label: "Node", kind, x, y, detail: "" });

describe("flow alignment", () => {
  it("places labels off the pipe and keeps arrow targets on the valve", () => {
    const horizontal = getValveAdornment(true);
    expect(horizontal).toMatchObject({ width: 22, height: 30 });
    expect(horizontal.labelTop).toBeGreaterThan(horizontal.height);
    const vertical = getValveAdornment(false);
    expect(vertical).toMatchObject({ width: 30, height: 22 });
    expect(vertical.labelLeft).toBeGreaterThan(vertical.width);
    expect(vertical.labelTop).toBe(vertical.height / 2);
  });
  it("uses visible endpoint bounds, not the midpoint between unequal nodes", () => {
    const layout = getFlowLayout(node(0, 0, "cloud"), node(400, 0));
    expect(layout.sourceX).toBe(CLOUD_SIZE.width / 2);
    expect(layout.targetX).toBe(400 - getNodeLayout(node(400, 0)).width / 2);
    expect(layout.x).toBe((layout.sourceX + layout.targetX) / 2);
    expect(layout.y).toBe(0);
    expect(layout.valveHorizontal).toBe(true);
  });
  it.each([[400, 0, true], [-400, 0, true], [0, 400, false], [0, -400, false]] as const)("centres a straight valve towards %s,%s", (x, y, horizontal) => {
    const layout = getFlowLayout(node(0, 0), node(x, y));
    expect(layout.x).toBe(x / 2);
    expect(layout.y).toBe(y / 2);
    expect(layout.valveHorizontal).toBe(horizontal);
  });
  it("orients a valve along the middle segment of a stepped pipe", () => {
    expect(getFlowLayout(node(0, 0), node(400, 100)).valveHorizontal).toBe(false);
    expect(getFlowLayout(node(0, 0), node(100, 400)).valveHorizontal).toBe(true);
  });
  it("keeps cloud geometry independent of its hidden name", () => {
    expect(getNodeLayout({ ...node(0, 0, "cloud"), label: "A long source name" })).toEqual({ width: 28, height: 14 });
  });
});

describe("parallel flows between the same stocks (Vensim's Thu Flu)", () => {
  const susceptible: GraphNode = { id: "susceptible", label: "SUSCEPTIBLE", kind: "stock", x: 760, y: 224, detail: "" };
  const infected: GraphNode = { id: "infected", label: "INFECTED", kind: "stock", x: 1327, y: 224, detail: "" };
  const infection = { id: "infection_rate", from: "susceptible", to: "infected", kind: "flow" as const };
  const recovery = { id: "recovery_rate", from: "infected", to: "susceptible", kind: "flow" as const };

  it("gives opposing flows their own lane on their right, as Vensim draws Infection rate below and Recovery rate above", () => {
    const lanes = flowLanes([infection, recovery]);
    expect(lanes.get("infection_rate")).toBe(0.5);
    expect(lanes.get("recovery_rate")).toBe(0.5);
    const lower = getFlowLayout(susceptible, infected, lanes.get("infection_rate"));
    const upper = getFlowLayout(infected, susceptible, lanes.get("recovery_rate"));
    expect(lower.y).toBeCloseTo(224 + FLOW_LANE_SPACING / 2, 6);
    expect(upper.y).toBeCloseTo(224 - FLOW_LANE_SPACING / 2, 6);
    expect(lower.y - upper.y).toBe(FLOW_LANE_SPACING);
    // Both pipes stay straight and their valves no longer overlap.
    expect(lower.path).toMatch(/^M[^Q]*L/);
    expect(Math.abs(lower.y - upper.y)).toBeGreaterThan(getValveAdornment(true).height);
  });

  it("puts each rate's name on the outer side of its pipe", () => {
    const lanes = flowLanes([infection, recovery]);
    expect(getFlowLayout(susceptible, infected, lanes.get("infection_rate")).labelSide).toBe("after");
    expect(getFlowLayout(infected, susceptible, lanes.get("recovery_rate")).labelSide).toBe("before");
    const above = getValveAdornment(true, "before");
    expect(above.labelTop).toBeLessThan(0);
    const left = getValveAdornment(false, "before");
    expect(left.labelLeft).toBeLessThan(0);
  });

  it("spreads same-direction flows about the centre and leaves a lone flow centred", () => {
    const lanes = flowLanes([infection, { ...infection, id: "second" }, { ...infection, id: "third" }]);
    expect([lanes.get("infection_rate"), lanes.get("second"), lanes.get("third")]).toEqual([-1, 0, 1]);
    expect(flowLanes([infection]).size).toBe(0);
    expect(getFlowLayout(susceptible, infected).y).toBe(224);
    expect(getFlowLayout(susceptible, infected).labelSide).toBe("after");
  });

  it("keeps a lane inside both ends, even next to a small cloud", () => {
    const cloud: GraphNode = { id: "c", label: "", kind: "cloud", x: 400, y: 224, detail: "" };
    const layout = getFlowLayout(cloud, infected, 3);
    // This compact cloud has no room for a lane offset: keep the pipe centred.
    expect(layout.sourceY).toBe(cloud.y);
    expect(layout.y).toBe(224);
  });

  it("moves vertical pipes sideways: right of travel is west going down and east going up", () => {
    const top: GraphNode = { ...susceptible, id: "top", x: 0, y: 0 };
    const bottom: GraphNode = { ...susceptible, id: "bottom", x: 0, y: 400 };
    expect(getFlowLayout(top, bottom, 0.5).x).toBeCloseTo(-FLOW_LANE_SPACING / 2, 6);
    expect(getFlowLayout(bottom, top, 0.5).x).toBeCloseTo(FLOW_LANE_SPACING / 2, 6);
  });
});

describe("nearly aligned stocks", () => {
  it("draws one straight pipe with an upright valve when the stocks are a few px apart, like Thu Flu's 224 and 222", () => {
    const left: GraphNode = { id: "s", label: "S", kind: "stock", x: 760, y: 224, detail: "" };
    const right: GraphNode = { id: "i", label: "I", kind: "stock", x: 1327, y: 222, detail: "" };
    const layout = getFlowLayout(left, right, 0.5);
    expect(layout.path).not.toMatch(/Q|A/);
    expect(layout.valveHorizontal).toBe(true);
    expect(layout.labelSide).toBe("after");
    // A real offset still steps.
    expect(getFlowLayout(left, { ...right, y: 300 }).path).toMatch(/Q/);
  });
});
