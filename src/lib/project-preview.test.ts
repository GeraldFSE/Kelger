import { expect, it } from "vitest";
import { previewBounds } from "./project-preview";
it("gives blank canvases a stable preview area", () => {
  expect(previewBounds([])).toBe("0 0 640 280");
});
it("fits distant nodes without changing their saved positions", () => {
  const nodes = [{ id: "a", label: "A", kind: "stock", x: -500, y: 700 }, { id: "b", label: "B", kind: "variable", x: 3000, y: 4000 }];
  const [x,y,w,h] = previewBounds(nodes).split(" ").map(Number);
  for (const node of nodes) { expect(node.x).toBeGreaterThan(x); expect(node.x).toBeLessThan(x+w); expect(node.y).toBeGreaterThan(y); expect(node.y).toBeLessThan(y+h); }
  expect(nodes[0].x).toBe(-500);
});
