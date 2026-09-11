import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/intervention/route";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";

function node(id: string, label: string, kind: GraphNode["kind"], extra: Partial<GraphNode> = {}): GraphNode {
  return { id, label, kind, x: 0, y: 0, detail: "", ...extra };
}

const nodes = [node("inventory", "Inventory", "stock"), node("supplier", "Supplier", "cloud")];
const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", equation: "10" }];

function post(body: unknown) {
  return POST(new Request("http://localhost/api/intervention", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
}

function openaiReply(reply: unknown) {
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }), { status: 200, headers: { "content-type": "application/json" } });
}

const baseRequest = { sessionId: "s1", condition: "integrated_ai", trigger: "request", taskVersion: "inventory-v1", nodes, edges };

describe("POST /api/intervention", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects malformed and non-integrated requests without calling a provider", async () => {
    expect((await post({ nope: true })).status).toBe(400);
    expect((await post({ ...baseRequest, condition: "external_ai" })).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a guarded next step with scoped highlights", async () => {
    fetchMock.mockResolvedValueOnce(openaiReply({ message: "Look at Inventory and check what it needs before it can start.", highlightNodeIds: ["inventory", "ghost"], highlightLinkIds: [] }));
    const response = await post(baseRequest);
    const payload = await response.json() as { message: string; promptType: string; source: string; highlightNodeIds: string[]; decision: { action: string; targetNodeIds: string[] } };

    expect(response.status).toBe(200);
    expect(payload.promptType).toBe("next_step");
    expect(payload.source).toBe("openai");
    expect(payload.decision.targetNodeIds).toEqual(["inventory"]);
    expect(payload.highlightNodeIds).toEqual(["inventory"]);
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { response_format: { json_schema: { name: string } } };
    expect(body.response_format.json_schema.name).toBe("guide_step");
  });

  it("retries once with the rejection reason, then serves the corrected reply", async () => {
    fetchMock
      .mockResolvedValueOnce(openaiReply({ message: "Set Inventory to 100.", highlightNodeIds: [], highlightLinkIds: [] }))
      .mockResolvedValueOnce(openaiReply({ message: "Look at Inventory and check whether it has a starting level.", highlightNodeIds: [], highlightLinkIds: [] }));
    const response = await post(baseRequest);
    const payload = await response.json() as { message: string; highlightNodeIds: string[] };

    expect(response.status).toBe(200);
    expect(payload.message).toBe("Look at Inventory and check whether it has a starting level.");
    expect(payload.highlightNodeIds).toEqual(["inventory"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const retryBody = JSON.parse(String((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body)) as { messages: Array<{ content: string }> };
    expect(retryBody.messages[0].content).toContain("rejected because: do not name the exact edit");
  });

  it("returns the neutral 503 when both attempts leak, with no substitute text", async () => {
    fetchMock
      .mockResolvedValueOnce(openaiReply({ message: "Set Inventory to 100.", highlightNodeIds: [], highlightLinkIds: [] }))
      .mockResolvedValueOnce(openaiReply({ message: "Inventory = 100 is the answer.", highlightNodeIds: [], highlightLinkIds: [] }));
    const response = await post(baseRequest);
    const payload = await response.json() as { code: string; message?: string; stage: string };

    expect(response.status).toBe(503);
    expect(payload.code).toBe("AI_UNAVAILABLE");
    expect(payload.stage).toBe("guard");
    expect(payload.message).toBeUndefined();
  });

  it("does not retry a provider outage", async () => {
    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const response = await post(baseRequest);
    expect(response.status).toBe(503);
    expect((await response.json() as { stage: string }).stage).toBe("provider");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
