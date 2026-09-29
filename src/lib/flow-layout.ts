import { getSmoothStepPath, getStraightPath, Position } from "@xyflow/react";
import type { GraphNode } from "@/lib/demo-model";
import { getNodeLayout } from "@/lib/node-layout";

/** Arrow targets match the valve, independently of the rate-name length. */
export function getValveAdornment(horizontal: boolean) {
  return horizontal
    ? { width: 22, height: 30, labelLeft: 11, labelTop: 36, labelTransform: "translateX(-50%)" }
    : { width: 30, height: 22, labelLeft: 38, labelTop: 11, labelTransform: "translateY(-50%)" };
}

/** Shared by the visible pipe and the invisible causal-arrow target. */
export function getFlowLayout(source: GraphNode, target: GraphNode) {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const direction = (horizontal ? dx : dy) >= 0 ? 1 : -1;
  const a = getNodeLayout(source);
  const b = getNodeLayout(target);
  const sourceX = source.x + (horizontal ? direction * a.width / 2 : 0);
  const sourceY = source.y + (horizontal ? 0 : direction * a.height / 2);
  const targetX = target.x - (horizontal ? direction * b.width / 2 : 0);
  const targetY = target.y - (horizontal ? 0 : direction * b.height / 2);
  const sourcePosition = horizontal ? (direction > 0 ? Position.Right : Position.Left) : (direction > 0 ? Position.Bottom : Position.Top);
  const targetPosition = horizontal ? (direction > 0 ? Position.Left : Position.Right) : (direction > 0 ? Position.Top : Position.Bottom);
  const params = { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition };
  const aligned = Math.abs(sourceX - targetX) < 1 || Math.abs(sourceY - targetY) < 1;
  const [path, x, y] = aligned ? getStraightPath(params) : getSmoothStepPath({ ...params, borderRadius: 8 });
  // An offset pipe turns across its middle. When its 20px endpoint gaps
  // overlap, SmoothStep routes back around them and swaps the middle axis.
  const forwardGap = direction * (horizontal ? targetX - sourceX : targetY - sourceY);
  const valveHorizontal = aligned ? Math.abs(targetX - sourceX) >= Math.abs(targetY - sourceY) : forwardGap <= 40 ? horizontal : !horizontal;
  return { ...params, path, x, y, valveHorizontal };
}
