import type { GraphNode } from "@/lib/demo-model";

export const LABEL_LINE_HEIGHT = 17;

/** Clouds are unlabelled sources/sinks, so they keep one small fixed size (half the old 168 × 72 box). */
export const CLOUD_SIZE = { width: 84, height: 36 } as const;

export function getNodeLayout(node: GraphNode) {
  if (node.kind === "cloud") return { ...CLOUD_SIZE };
  const labelLines = node.label.split(/\r?\n/);
  const longestLine = Math.max(...labelLines.map((line) => line.trim().length), 1);
  const baseWidth = node.kind === "stock" ? 158 : node.kind === "flow" ? 142 : node.kind === "loop" ? 144 : 144;
  const baseHeight = node.kind === "stock" ? 76 : node.kind === "flow" ? 54 : node.kind === "loop" ? 64 : 64;
  const contentWidth = longestLine * 7.4;
  const width = Math.min(330, Math.max(baseWidth, Math.round(contentWidth + 46)));
  const labelBlockHeight = labelLines.length * LABEL_LINE_HEIGHT;
  const contentHeight = 10 + labelBlockHeight + (node.value ? 20 : 0);
  const height = Math.max(baseHeight, contentHeight + 24);

  return { width, height };
}
