import { getSmoothStepPath, getStraightPath, Position } from "@xyflow/react";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { getNodeLayout } from "@/lib/node-layout";

/** Pipes whose ends are this close across the pipe are drawn straight. */
const ALIGN_TOLERANCE = 12;

/** Gap between neighbouring pipes that join the same two stocks, in canvas px. */
export const FLOW_LANE_SPACING = 34;

/** Rate-name bounds for outgoing information links, using the label's 12px monospace metrics. */
export function flowSourceBounds(label: string, horizontal: boolean, side: "before" | "after" = "after") {
  const width = Math.min(220, Math.max(24, label.length * 7.2 + 12));
  const height = Math.max(1, Math.ceil((label.length * 7.2) / (width - 12))) * 15.6 + 6;
  const sign = side === "before" ? -1 : 1;
  return { width, height, x: horizontal ? 0 : sign * (23 + width / 2), y: horizontal ? sign * (21 + height / 2) : 0 };
}

/**
 * Arrow targets match the valve, independently of the rate-name length. The
 * name goes below (or right of) the valve, or above (or left of) it when the
 * pipe runs in an upper (or left) lane, so it never sits on a neighbouring pipe.
 */
export function getValveAdornment(horizontal: boolean, labelSide: "before" | "after" = "after") {
  if (horizontal) return labelSide === "after"
    ? { width: 22, height: 30, labelLeft: 11, labelTop: 36, labelTransform: "translateX(-50%)" }
    : { width: 22, height: 30, labelLeft: 11, labelTop: -6, labelTransform: "translate(-50%, -100%)" };
  return labelSide === "after"
    ? { width: 30, height: 22, labelLeft: 38, labelTop: 11, labelTransform: "translateY(-50%)" }
    : { width: 30, height: 22, labelLeft: -8, labelTop: 11, labelTransform: "translate(-100%, -50%)" };
}

/**
 * Lanes for flows that join the same two stocks, as Vensim draws Thu Flu:
 * each flow's lane is measured to the right of its own direction of travel,
 * in units of FLOW_LANE_SPACING. Opposing flows keep to their right
 * (Infection rate S→I runs below, Recovery rate I→S above); flows in one
 * direction spread evenly about the centre line. A lone flow stays centred.
 */
export function flowLanes(edges: GraphEdge[]): Map<string, number> {
  const groups = new Map<string, GraphEdge[]>();
  for (const edge of edges) {
    if (edge.kind !== "flow") continue;
    const key = [edge.from, edge.to].sort().join("\u0000");
    groups.set(key, [...(groups.get(key) ?? []), edge]);
  }
  const lanes = new Map<string, number>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // The canonical direction runs from the alphabetically first endpoint; its right side is the reverse flows' left.
    const first = [group[0].from, group[0].to].sort()[0];
    const forward = group.filter((edge) => edge.from === first);
    const backward = group.filter((edge) => edge.from !== first);
    if (forward.length && backward.length) {
      forward.forEach((edge, index) => lanes.set(edge.id, index + 0.5));
      backward.forEach((edge, index) => lanes.set(edge.id, index + 0.5));
    } else {
      // All one way: centred slots, measured right of that shared direction.
      group.forEach((edge, index) => lanes.set(edge.id, index - (group.length - 1) / 2));
    }
  }
  return lanes;
}

/** Shared by the visible pipe and the invisible causal-arrow target; `lane` comes from `flowLanes`. */
export function getFlowLayout(source: GraphNode, target: GraphNode, lane = 0) {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const direction = (horizontal ? dx : dy) >= 0 ? 1 : -1;
  const a = getNodeLayout(source);
  const b = getNodeLayout(target);
  // Move the pipe sideways into its lane, to the right of travel, staying 8 px inside both ends' sides.
  const room = Math.max(0, Math.min(horizontal ? a.height : a.width, horizontal ? b.height : b.width) / 2 - 8);
  const offset = Math.max(-room, Math.min(room, lane * FLOW_LANE_SPACING));
  // Right of travel in screen coordinates: down for an eastbound pipe, up for westbound, west for southbound, east for northbound.
  const shiftX = horizontal ? 0 : -direction * offset;
  const shiftY = horizontal ? direction * offset : 0;
  const sourceX = source.x + (horizontal ? direction * a.width / 2 : 0) + shiftX;
  const sourceY = source.y + (horizontal ? 0 : direction * a.height / 2) + shiftY;
  const targetX = target.x - (horizontal ? direction * b.width / 2 : 0) + shiftX;
  const targetY = target.y - (horizontal ? 0 : direction * b.height / 2) + shiftY;
  const sourcePosition = horizontal ? (direction > 0 ? Position.Right : Position.Left) : (direction > 0 ? Position.Bottom : Position.Top);
  const targetPosition = horizontal ? (direction > 0 ? Position.Left : Position.Right) : (direction > 0 ? Position.Top : Position.Bottom);
  const params = { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition };
  // Ends within a few px of each other (Thu Flu's stocks sit at y 224 and 222) get one straight pipe, as in Vensim, not a stepped one.
  const aligned = horizontal ? Math.abs(sourceY - targetY) < ALIGN_TOLERANCE : Math.abs(sourceX - targetX) < ALIGN_TOLERANCE;
  const [path, x, y] = aligned ? getStraightPath(params) : getSmoothStepPath({ ...params, borderRadius: 8 });
  // An offset pipe turns across its middle. When its 20px endpoint gaps
  // overlap, SmoothStep routes back around them and swaps the middle axis.
  const forwardGap = direction * (horizontal ? targetX - sourceX : targetY - sourceY);
  const valveHorizontal = aligned ? Math.abs(targetX - sourceX) >= Math.abs(targetY - sourceY) : forwardGap <= 40 ? horizontal : !horizontal;
  // The rate's name goes on the outer side of an offset pipe: above or left when it was moved up or left.
  const labelSide: "before" | "after" = (horizontal ? shiftY : shiftX) < 0 ? "before" : "after";
  return { ...params, path, x, y, valveHorizontal, labelSide };
}
