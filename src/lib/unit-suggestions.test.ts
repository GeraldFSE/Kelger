import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { checkModelDimensions } from "@/lib/dimensions";
import { joinFlowUnits, splitFlowUnits, suggestFlowUnits, suggestStockUnits } from "@/lib/unit-suggestions";

const rabbits: GraphNode = { id: "rabbits", label: "Rabbits", kind: "stock", x: 0, y: 0, detail: "", units: "rabbit", initialValue: 10 };
const bare: GraphNode = { id: "bare", label: "Bare stock", kind: "stock", x: 0, y: 0, detail: "", initialValue: 10 };
const cloud: GraphNode = { id: "cloud", label: "Cloud", kind: "cloud", x: 0, y: 0, detail: "" };
const births: GraphEdge = { id: "births", from: "cloud", to: "rabbits", kind: "flow", label: "Births", equation: "2" };

describe("flow units", () => {
  it("splits and joins quantity per time", () => {
    expect(splitFlowUnits("rabbit/day")).toEqual({ quantity: "rabbit", time: "day" });
    expect(splitFlowUnits(" rabbit / day ")).toEqual({ quantity: "rabbit", time: "day" });
    expect(splitFlowUnits("rabbit")).toEqual({ quantity: "rabbit", time: "" });
    expect(splitFlowUnits(undefined)).toEqual({ quantity: "", time: "" });
    expect(joinFlowUnits({ quantity: "rabbit", time: "day" })).toBe("rabbit/day");
    expect(joinFlowUnits({ quantity: "rabbit", time: "" })).toBe("rabbit");
    expect(joinFlowUnits({ quantity: "", time: "day" })).toBe("");
  });

  it("suggests the stock's units per model time unit for a flow, and the quantity back for a stock", () => {
    expect(suggestFlowUnits(births, [rabbits, cloud], "day")).toEqual({ units: "rabbit/day", from: rabbits });
    expect(suggestFlowUnits({ ...births, to: "bare" }, [bare, cloud], "day")).toBeNull();
    const flowWithUnits = { ...births, to: "bare", units: "rabbit/week" };
    expect(suggestStockUnits(bare, [bare, cloud], [flowWithUnits])).toEqual({ units: "rabbit", from: flowWithUnits });
    expect(suggestStockUnits(bare, [bare, cloud], [{ ...births, to: "bare" }])).toBeNull();
  });

  it("flags a stock/flow unit mismatch naming both elements and the expected units", () => {
    const issues = checkModelDimensions([rabbits, cloud], [{ ...births, units: "kg/day" }], "day");
    const mismatch = issues.find((issue) => issue.kind === "mismatch");
    // Reported like Vensim's Units Check, without stopping the run.
    expect(mismatch?.severity).toBe("warning");
    expect(mismatch?.message).toBe("Births: units “kg/day” do not match Rabbits (“rabbit”). A flow into or out of Rabbits needs rabbit/day.");
    expect(mismatch).toMatchObject({ nodeIds: ["rabbits"], linkIds: ["births"] });
    expect(checkModelDimensions([rabbits, cloud], [{ ...births, units: "rabbit/day" }], "day").filter((issue) => issue.kind === "mismatch")).toEqual([]);
  });
});

describe("unit dropdown options", () => {
  it("offers the connected stock's units to a flow and the connected flows' quantities to a stock", async () => {
    const { flowQuantityOptions, stockUnitOptions } = await import("@/lib/unit-suggestions");
    expect(flowQuantityOptions(births, [rabbits, cloud])).toEqual(["rabbit"]);
    expect(flowQuantityOptions({ ...births, to: "bare" }, [bare, cloud])).toEqual([]);
    expect(stockUnitOptions(bare, [{ ...births, to: "bare", units: "rabbit/week" }, { ...births, id: "b2", from: "bare", to: "cloud", units: "rabbit/week" }])).toEqual(["rabbit"]);
    expect(stockUnitOptions(bare, [{ ...births, to: "bare" }])).toEqual([]);
  });
});

describe("project unit options", () => {
  it("collects the project's units and quantities, preferred ones first", async () => {
    const { projectUnitOptions, projectQuantityOptions, mergeUnitOptions } = await import("@/lib/unit-suggestions");
    const nodes = [rabbits, { ...bare, id: "money", label: "Money", units: "dollar" }, cloud];
    const edges = [{ ...births, units: "rabbit/day" }];
    expect(projectUnitOptions(nodes, edges)).toEqual(["rabbit", "dollar", "rabbit/day"]);
    expect(projectQuantityOptions(nodes, edges)).toEqual(["rabbit", "dollar"]);
    expect(mergeUnitOptions(["dollar"], ["rabbit", "dollar"])).toEqual(["dollar", "rabbit"]);
  });
});
