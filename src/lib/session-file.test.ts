import { describe, expect, it } from "vitest";
import { modelImportContent, parseSessionFile } from "@/lib/session-file";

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
