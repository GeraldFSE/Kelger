import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("uses Kelger for navigation and share previews while remaining non-indexable", () => {
  const layout = readFileSync("src/app/layout.tsx", "utf8");
  expect(layout).toContain('siteName: "Kelger"');
  expect(layout).toContain('title: "Kelger | Systems Thinking"');
  expect(layout).toContain("index: false, follow: false");
  expect(readFileSync("src/components/site-nav.tsx", "utf8")).toContain("KELGER");
  expect(readFileSync("src/app/opengraph-image.tsx", "utf8")).toContain(">Kelger</span>");
});
