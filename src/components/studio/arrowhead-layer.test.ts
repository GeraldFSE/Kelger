import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("paints causal heads and polarity above opaque flow labels without raising the edge hit area", () => {
  const canvas = readFileSync("src/components/studio/graph-canvas.tsx", "utf8");
  const css = readFileSync("src/app/globals.css", "utf8");
  const causal = canvas.slice(canvas.indexOf("function CausalArrowEdge("), canvas.indexOf("const edgeTypes"));
  const portal = causal.slice(causal.indexOf("<EdgeLabelRenderer>"), causal.indexOf("</EdgeLabelRenderer>"));
  expect(portal).toContain('className="causal-arrow-head"');
  expect(portal).toContain('className="causal-arrow-polarity"');
  // The head follows the same trimmed curve as the line, including live bends.
  expect(portal).toContain('<path d={path} fill="none" stroke="none" markerEnd={markerEnd} />');
  expect(causal.match(/<BaseEdge[^>]+>/)?.[0]).not.toContain("markerEnd");
  const headRule = css.match(/\.studio-app \.causal-arrow-head \{([^}]+)\}/)![1];
  const labelRule = css.match(/\.studio-app \.flow-valve-label \{[^}]*z-index:\s*(\d+)/)![1];
  expect(Number(headRule.match(/z-index:\s*(\d+)/)![1])).toBeGreaterThan(Number(labelRule));
  expect(headRule).toContain("pointer-events: none");
  expect(headRule).toContain("overflow: visible");
  const polarityRule = css.match(/\.studio-app \.causal-arrow-polarity \{([^}]+)\}/)![1];
  expect(Number(polarityRule.match(/z-index:\s*(\d+)/)![1])).toBeGreaterThan(Number(labelRule));
  expect(polarityRule).toContain("pointer-events: none");
});
