import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("wires flow double-clicks to inline editing instead of the settings popover", () => {
  const canvas = readFileSync("src/components/studio/graph-canvas.tsx", "utf8");
  const studio = readFileSync("src/components/studio/studio-session.tsx", "utf8");
  expect(canvas).toContain('onEdgeDoubleClick={(event, edge) => { if (edge.type === "flow")');
  expect(canvas).toContain('data.onStartRename?.(id)');
  expect(canvas).toContain('if (edgeClickTimer.current) clearTimeout(edgeClickTimer.current)');
  expect(canvas).toContain('onBlur={() => finishRename(true)}');
  expect(canvas).toContain('if (event.key === "Escape") { event.preventDefault(); finishRename(false); }');
  expect(studio).toContain('onFlowEditStart={() => { setEdgeMenu(null); setPanelOpen(false); }}');
  expect(studio).toContain('onFlowLabelSave={(id, label) => updateEdge(id, { label })}');
});
