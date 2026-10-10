import type { GraphNode } from "@/lib/demo-model";

export const LABEL_LINE_HEIGHT = 17;

/** Unlabelled sources/sinks, large enough to meet the pipe cleanly. */
export const CLOUD_SIZE = { width: 112, height: 56 } as const;

export function getNodeLayout(node: GraphNode) {
  if (node.kind === "cloud") return { ...CLOUD_SIZE };
  // A shadow is just its grey `<Name>`, as in Vensim: no shape to fill, so it hugs the text.
  if (node.kind === "shadow") {
    // `<Name>` in the 14px display face is about 8.4px a character; wrap at 330px like other names.
    const textWidth = (node.label.trim().length + 2) * 8.4;
    const width = Math.min(330, Math.max(72, Math.round(textWidth + 24)));
    const lines = width < 330 ? 1 : Math.ceil(textWidth / (330 - 24));
    return { width, height: Math.max(36, lines * LABEL_LINE_HEIGHT + 16) };
  }
  const labelLines = node.label.split(/\r?\n/);
  const longestLine = Math.max(...labelLines.map((line) => line.trim().length), 1);
  const baseWidth = node.kind === "stock" ? 158 : node.kind === "flow" ? 142 : node.kind === "loop" ? 144 : 144;
  const baseHeight = node.kind === "stock" ? 76 : node.kind === "flow" ? 54 : node.kind === "loop" ? 64 : 64;
  const contentWidth = longestLine * 7.4;
  const width = Math.min(330, Math.max(baseWidth, Math.round(contentWidth + 46)));
  const labelBlockHeight = labelLines.length * LABEL_LINE_HEIGHT;
  const contentHeight = 10 + labelBlockHeight;
  const height = Math.max(baseHeight, contentHeight + 24);

  return { width, height };
}
