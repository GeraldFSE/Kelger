import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("removes the extra title container outline only while editing", () => {
  const editor = readFileSync("src/components/studio/studio-session.tsx", "utf8");
  const styles = readFileSync("src/app/globals.css", "utf8");
  expect(editor).toContain('titleEditing && "studio-breadcrumb--editing"');
  expect(styles).toMatch(/\.studio-breadcrumb\.studio-breadcrumb--editing\s*\{[^}]*border-color: transparent;[^}]*background: transparent;[^}]*box-shadow: none;/);
});

it("removes the reserved Inputs column when inputs are hidden", () => {
  const editor = readFileSync("src/components/studio/equation-editor.tsx", "utf8");
  const styles = readFileSync("src/app/globals.css", "utf8");
  expect(editor).toContain('!showCauses && "equation-editor-body--single"');
  expect(styles).toMatch(/\.equation-editor-body--single\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
});
