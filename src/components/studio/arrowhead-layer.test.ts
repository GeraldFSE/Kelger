import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("keeps arrow lines above model shapes, names above lines, and heads and polarity above names", () => {
  const canvas = readFileSync("src/components/studio/graph-canvas.tsx", "utf8");
  const css = readFileSync("src/app/globals.css", "utf8");
  const causal = canvas.slice(canvas.indexOf("function CausalArrowEdge("), canvas.indexOf("const edgeTypes"));
  const portal = causal.slice(causal.indexOf("<EdgeLabelRenderer>"), causal.indexOf("</EdgeLabelRenderer>"));
  expect(portal).toContain('className="causal-arrow-foreground"');
  expect(portal).toContain('className="causal-arrow-polarity"');
  // The head follows the same trimmed curve as the line, including live bends.
  expect(portal).toContain('<path d={path} fill="none" stroke={stroke}');
  expect(portal).toContain('markerEnd={markerEnd}');
  expect(portal).toContain('strokeDasharray={data?.errorHighlighted ? "7 4" : undefined}');
  expect(causal).toContain('<BaseEdge id={id} path={path} style={{ opacity: 0 }} />');
  expect(causal.match(/<BaseEdge[^>]+>/)?.[0]).not.toContain("markerEnd");
  const lineRule = css.match(/\.studio-app \.causal-arrow-foreground \{([^}]+)\}/)![1];
  const headRule = css.match(/\.studio-app \.causal-arrow-head \{([^}]+)\}/)![1];
  const labelRule = css.match(/\.studio-app \.flow-valve-label \{[^}]*z-index:\s*(\d+)/)![1];
  expect(Number(headRule.match(/z-index:\s*(\d+)/)![1])).toBeGreaterThan(Number(labelRule));
  expect(Number(headRule.match(/z-index:\s*(\d+)/)![1])).toBeGreaterThan(1001);
  expect(Number(lineRule.match(/z-index:\s*(\d+)/)![1])).toBeGreaterThan(1001);
  expect(Number(lineRule.match(/z-index:\s*(\d+)/)![1])).toBeLessThan(Number(labelRule));
  expect(headRule).toContain("pointer-events: none");
  expect(headRule).toContain("overflow: visible");
  const polarityRule = css.match(/\.studio-app \.causal-arrow-polarity \{([^}]+)\}/)![1];
  expect(Number(polarityRule.match(/z-index:\s*(\d+)/)![1])).toBeGreaterThan(Number(labelRule));
  expect(Number(polarityRule.match(/z-index:\s*(\d+)/)![1])).toBeGreaterThan(1001);
  expect(polarityRule).toContain("pointer-events: none");
  expect(canvas).toContain('className="graph-node-label model-name-halo"');
  expect(canvas).toContain('left: positionAbsoluteX, top: positionAbsoluteY');
  expect(canvas).toContain('className="flow-valve-label model-name-halo nodrag nopan"');
  const overlay = css.match(/\.studio-app \.graph-name-overlay \{([^}]+)\}/)![1];
  expect(Number(overlay.match(/z-index:\s*(\d+)/)![1])).toBe(Number(labelRule));
  expect(overlay).toContain("pointer-events: none");
  expect(overlay).toContain("background: transparent");
  expect(css).toContain('.studio-app .model-name-halo { -webkit-text-stroke: 4px #fff; paint-order: stroke fill; }');
});
