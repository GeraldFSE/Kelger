import { describe, expect, it } from "vitest";

import { getPasswordConfirmationError } from "@/lib/auth-validation";
import { CANVAS_HEIGHT, CANVAS_PADDING, CANVAS_WIDTH, GRID_SIZE, getCanvasBoundarySides } from "@/lib/canvas";
import { MODEL_SCHEMA_VERSION, operationTypeForKind, type ModelOperationKind } from "@/lib/model-persistence";
import { getPresenceTextColor, presenceAvatars, presenceColors } from "@/lib/presence";
import { cn } from "@/lib/utils";

describe("model operation metadata", () => {
  it("maps every operation kind to its stored operation type", () => {
    const expected: Record<ModelOperationKind, string> = {
      add_node: "node/add", move_node: "node/move", move_nodes: "nodes/move", format_nodes: "nodes/move", update_node: "node/update", estimate_parameters: "parameters/update",
      add_edge: "edge/add", update_edge: "edge/update", update_title: "session/update", delete_nodes: "node/delete", delete_edges: "edge/delete", import_snapshot: "model/import",
    };
    for (const [kind, type] of Object.entries(expected)) expect(operationTypeForKind(kind as ModelOperationKind)).toBe(type);
    expect(MODEL_SCHEMA_VERSION).toBe(1);
  });
});

describe("presence identity colours", () => {
  it("uses dark text on light colours and white text on dark or invalid colours", () => {
    expect(getPresenceTextColor("#ffffff")).toBe("#111111");
    expect(getPresenceTextColor("D9A441")).toBe("#111111");
    expect(getPresenceTextColor("#2488C6")).toBe("#ffffff");
    expect(getPresenceTextColor("not-a-colour")).toBe("#ffffff");
  });

  it("offers distinct avatars and valid hex colours", () => {
    expect(new Set(presenceAvatars.map((avatar) => avatar.id)).size).toBe(presenceAvatars.length);
    for (const colour of presenceColors) expect(colour).toMatch(/^#[0-9A-F]{6}$/i);
  });
});

describe("class name helper", () => {
  it("joins conditional classes and lets later Tailwind classes win", () => {
    expect(cn("px-2", false && "hidden", ["text-sm", { "font-bold": true, italic: false }])).toBe("px-2 text-sm font-bold");
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4");
  });
});

describe("canvas edges", () => {
  const threshold = CANVAS_PADDING + GRID_SIZE / 2;
  it("names each canvas edge a node touches, accounting for its size", () => {
    expect(getCanvasBoundarySides({ x: CANVAS_WIDTH / 2, y: CANVAS_HEIGHT / 2 })).toEqual([]);
    expect(getCanvasBoundarySides({ x: threshold, y: threshold })).toEqual(["top", "left"]);
    expect(getCanvasBoundarySides({ x: CANVAS_WIDTH - threshold, y: CANVAS_HEIGHT - threshold })).toEqual(["right", "bottom"]);
    // A 100 px wide node 60 px from the left already overlaps the boundary zone.
    expect(getCanvasBoundarySides({ x: threshold + 40, y: CANVAS_HEIGHT / 2 }, { width: 100, height: 40 })).toEqual(["left"]);
  });
});

describe("password confirmation", () => {
  it("asks for a confirmation, then requires it to match", () => {
    expect(getPasswordConfirmationError("Secret-1", "")).toBe("Confirm your password.");
    expect(getPasswordConfirmationError("Secret-1", "Secret-2")).toBe("Passwords do not match.");
    expect(getPasswordConfirmationError("Secret-1", "Secret-1")).toBeNull();
  });
});
