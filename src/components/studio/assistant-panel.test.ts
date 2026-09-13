import { describe, expect, it } from "vitest";

import { edgeName } from "@/components/studio/assistant-panel";
import type { GraphNode } from "@/lib/demo-model";

const nodes: GraphNode[] = [
  { id: "inv", label: "Inventory", kind: "stock", x: 0, y: 0, detail: "" },
  { id: "ord", label: "Order\n rate", kind: "variable", x: 0, y: 0, detail: "" },
  { id: "sup", label: "Supplier", kind: "cloud", x: 0, y: 0, detail: "" },
];

describe("edgeName", () => {
  it("names a causal link by its endpoints and sign", () => {
    expect(edgeName({ id: "e", from: "inv", to: "ord", polarity: "-" }, nodes)).toBe("Inventory → Order rate -");
    expect(edgeName({ id: "e", from: "inv", to: "ord" }, nodes)).toBe("Inventory → Order rate");
  });

  it("prefers a flow's own label and falls back to its endpoints", () => {
    expect(edgeName({ id: "f", from: "sup", to: "inv", kind: "flow", label: "Deliveries" }, nodes)).toBe("Deliveries");
    expect(edgeName({ id: "f", from: "sup", to: "inv", kind: "flow" }, nodes)).toBe("Supplier → Inventory");
  });

  it("degrades to a generic name when an endpoint is gone", () => {
    expect(edgeName({ id: "e", from: "inv", to: "missing" }, nodes)).toBe("an arrow");
    expect(edgeName({ id: "f", from: "inv", to: "missing", kind: "flow" }, nodes)).toBe("a flow");
  });
});
