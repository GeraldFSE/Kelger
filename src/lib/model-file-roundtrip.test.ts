import { describe, expect, it } from "vitest";

import thuFluFile from "../../thu-flu-sfd.json";
import { CANVAS_CENTER, CANVAS_HEIGHT, CANVAS_WIDTH, GRID_SIZE, centerModelOnCanvas, getModelCenter } from "@/lib/canvas";
import { cloudOperation } from "@/lib/cloud-operation";
import { modelImportContent, createSessionFile, parseSessionFile } from "@/lib/session-file";
import { fromSimulationSettings, toModelSettingsDraft, toSimulationSettings, validateModelSettings } from "@/lib/model-settings";
import { simulate } from "@/lib/simulation";

/** What the Studio does with a chosen file: parse, centre, keep the project's title, apply its time bounds. */
function importFile(text: string, projectTitle: string) {
  const parsed = parseSessionFile(JSON.parse(text) as unknown);
  if (!parsed.ok) throw new Error(parsed.error);
  const content = modelImportContent(projectTitle, { ...parsed.value, nodes: centerModelOnCanvas(parsed.value.nodes) });
  return { content, settings: parsed.value.modelSettings ? toSimulationSettings(parsed.value.modelSettings) : null };
}

describe("export → import → simulate", () => {
  const original = parseSessionFile(thuFluFile);
  if (!original.ok) throw new Error(original.error);

  it("imports Thu Flu into the middle of the canvas with its time bounds and the project's own title", () => {
    const { content, settings } = importFile(JSON.stringify(thuFluFile), "My flu project");
    expect(content.title).toBe("My flu project");
    const center = getModelCenter(content.nodes);
    expect(Math.abs(center.x - CANVAS_CENTER.x)).toBeLessThanOrEqual(GRID_SIZE / 2);
    expect(Math.abs(center.y - CANVAS_CENTER.y)).toBeLessThanOrEqual(GRID_SIZE / 2);
    for (const node of content.nodes) {
      expect(node.x).toBeGreaterThan(0);
      expect(node.x).toBeLessThan(CANVAS_WIDTH);
      expect(node.y).toBeGreaterThan(0);
      expect(node.y).toBeLessThan(CANVAS_HEIGHT);
    }
    expect(settings).toEqual({ initialTime: 0, finalTime: 6, timeStep: 0.0625, savePer: 0.0625, timeUnit: "month" });
  });

  it("simulates the centred import exactly like the original: position never changes behaviour", () => {
    const { content, settings } = importFile(JSON.stringify(thuFluFile), "Thu Flu");
    const before = simulate(original.value.nodes, original.value.edges, settings!);
    const after = simulate(content.nodes, content.edges, settings!);
    expect(after.errors).toEqual([]);
    expect(after.points).toHaveLength(6 / 0.0625 + 1);
    expect(after.points).toEqual(before.points);
  });

  it("re-exports what was imported, so a second round trip is a no-op", () => {
    const first = importFile(JSON.stringify(thuFluFile), "Thu Flu");
    const exported = createSessionFile("p1", first.content.title, first.content.nodes, first.content.edges, fromSimulationSettings(first.settings!));
    const second = importFile(JSON.stringify(exported), "Thu Flu");
    expect(second.content.nodes).toEqual(first.content.nodes);
    expect(second.content.edges).toEqual(first.content.edges);
    expect(second.settings).toEqual(first.settings);
  });

  it("carries a typed, non-power-of-two TIME STEP through export, import and a run", () => {
    const validation = validateModelSettings({ ...toModelSettingsDraft({ timeUnit: "month", initialTime: 0, finalTime: 6, timeStep: 1 }), timeStep: "0.1" });
    if (!validation.ok) throw new Error(JSON.stringify(validation.errors));
    const exported = createSessionFile("p1", "Thu Flu", original.value.nodes, original.value.edges, validation.settings);
    const { content, settings } = importFile(JSON.stringify(exported), "Thu Flu");
    expect(settings?.timeStep).toBe(0.1);
    const run = simulate(content.nodes, content.edges, settings!);
    expect(run.errors).toEqual([]);
    expect(run.points).toHaveLength(61);
    expect(run.points.at(-1)?.time).toBeCloseTo(6);
  });

  it("sends the imported graph to the server without settings or undefined fields", () => {
    const { content } = importFile(JSON.stringify(thuFluFile), "Thu Flu");
    const importOperation: { kind: string; snapshot: typeof content; nodePatch?: object } = { kind: "import_snapshot", snapshot: content };
    const operation = cloudOperation(importOperation);
    const wire = JSON.parse(JSON.stringify(operation)) as { snapshot: Record<string, unknown> };
    expect(Object.keys(wire.snapshot).sort()).toEqual(["edges", "nodes", "title"]);
    expect(wire.snapshot.nodes).toEqual(content.nodes);
  });
});
