import { describe, expect, it } from "vitest";
import thuFluFile from "../../thu-flu-sfd.json";
import { THU_FLU_SETTINGS } from "@/lib/sample-projects";
import { createSessionFile, modelImportContent, parseSessionFile } from "@/lib/session-file";

describe("model imports into an existing project", () => {
  it.each(["Deer — app vs Vensim", "", "Another project"])("keeps the destination name when the file title is %j", (title) => {
    const parsed = parseSessionFile({ title, nodes: [{ id: "stock", label: "Deer", kind: "stock", x: 0, y: 0 }], edges: [] });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    const content = modelImportContent("My project", parsed.value);
    expect(content.title).toBe("My project");
    expect(content.nodes).toEqual(parsed.value.nodes);
    expect(content.edges).toEqual(parsed.value.edges);
    expect(parsed.value.title).not.toBe("My project");
  });
});

describe("model settings in model files", () => {
  const nodes = [{ id: "stock", label: "Deer", kind: "stock" as const, x: 0, y: 0, detail: "" }];
  const settings = { timeUnit: "month" as const, initialTime: 0, finalTime: 6, timeStep: 0.0625 };

  it("round-trips time bounds through export and import", () => {
    const file = createSessionFile("project", "Deer", nodes, [], settings);
    const parsed = parseSessionFile(JSON.parse(JSON.stringify(file)));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value.modelSettings).toEqual(settings);
  });

  it("omits settings from exports and imports that have none", () => {
    expect(createSessionFile("project", "Deer", nodes, [])).not.toHaveProperty("modelSettings");
    const parsed = parseSessionFile({ nodes, edges: [] });
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value).not.toHaveProperty("modelSettings");
  });

  it.each([
    { ...settings, timeUnit: "fortnight" },
    { ...settings, finalTime: -1 },
    { ...settings, timeStep: 0 },
    "month",
  ])("rejects invalid time bounds %j", (modelSettings) => {
    const parsed = parseSessionFile({ nodes, edges: [], modelSettings });
    expect(parsed).toEqual({ ok: false, error: "Import failed: the model settings (time bounds) are not valid." });
  });

  it("keeps settings out of the graph content sent to the project", () => {
    const parsed = parseSessionFile({ nodes, edges: [], modelSettings: settings });
    if (!parsed.ok) throw new Error(parsed.error);
    expect(modelImportContent("My project", parsed.value)).not.toHaveProperty("modelSettings");
  });

  it("ships the Thu Flu sample file with the sample's time bounds", () => {
    const parsed = parseSessionFile(thuFluFile);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value.modelSettings).toEqual(THU_FLU_SETTINGS);
  });
});
