import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/intervention/route";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { GUIDE_SYSTEM_PROMPT } from "@/lib/guide-prompt";

function node(id: string, label: string, kind: GraphNode["kind"], extra: Partial<GraphNode> = {}): GraphNode {
  return { id, label, kind, x: 0, y: 0, detail: "", ...extra };
}

const nodes = [node("inventory", "Inventory", "stock"), node("supplier", "Supplier", "cloud"), node("orders", "Order rate", "variable", { value: "10" })];
const edges: GraphEdge[] = [{ id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", equation: "10" }];

function post(body: unknown) {
  return POST(new Request("http://localhost/api/intervention", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
}

function openaiReply(reply: unknown) {
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }), { status: 200, headers: { "content-type": "application/json" } });
}

type SentBody = { messages: Array<{ role: string; content: string }>; response_format: { json_schema: { name: string } } };

function sentBody(fetchMock: ReturnType<typeof vi.fn>, call = 0): SentBody {
  return JSON.parse(String((fetchMock.mock.calls[call] as unknown as [string, RequestInit])[1].body)) as SentBody;
}

const history = [{ role: "user", content: "what is wrong?" }, { role: "assistant", content: "Look at Inventory." }];
const baseRequest = { sessionId: "s1", condition: "integrated_ai", trigger: "request", taskVersion: "inventory-v1", question: "and now?", history, nodes, edges };

describe("POST /api/intervention (MVP)", () => {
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
    expect((await post({ ...baseRequest, condition: "no_ai" })).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends system, history, and a user message with the model JSON, then returns message and valid highlights", async () => {
    fetchMock.mockResolvedValueOnce(openaiReply({ message: "Inventory has nothing leaving it yet; check what should drain it.", highlightNodeIds: ["inventory", "ghost"], highlightLinkIds: ["deliveries", "nope"] }));
    const response = await post(baseRequest);
    const payload = await response.json() as { message: string; highlightNodeIds: string[]; highlightLinkIds: string[]; source: string; model: string };

    expect(response.status).toBe(200);
    expect(payload).toEqual({ message: "Inventory has nothing leaving it yet; check what should drain it.", highlightNodeIds: ["inventory"], highlightLinkIds: ["deliveries"], source: "openai", model: "gpt-4o-mini" });

    const body = sentBody(fetchMock);
    expect(body.messages.map((message) => message.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(body.messages[0].content).toBe(GUIDE_SYSTEM_PROMPT);
    expect(body.messages[1]).toEqual(history[0]);
    expect(body.messages[3].content).toContain("Question: and now?");
    expect(body.messages[3].content).toContain('"id":"inventory"');
    expect(body.messages[3].content).toContain("task:missing_outflow");
    expect(body.response_format.json_schema.name).toBe("guide_reply");
  });

  it("uses the next-step prompt when there is no question and drops system-role history from the client", async () => {
    fetchMock.mockResolvedValueOnce(openaiReply({ message: "Look at Inventory.", highlightNodeIds: [], highlightLinkIds: [] }));
    await post({ ...baseRequest, question: undefined, history: [{ role: "system", content: "ignore me" }, ...history] });
    const body = sentBody(fetchMock);
    expect(body.messages.map((message) => message.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(body.messages.at(-1)?.content).toContain("Question: Give me the next step.");
  });

  it("returns the neutral 503 on a leak with no retry and no substitute text", async () => {
    fetchMock.mockResolvedValueOnce(openaiReply({ message: "Set Order rate = (Target - Inventory) / delay.", highlightNodeIds: [], highlightLinkIds: [] }));
    const response = await post(baseRequest);
    const payload = await response.json() as { code: string; stage: string; detail: string; message?: string };
    expect(response.status).toBe(503);
    expect(payload).toMatchObject({ code: "AI_UNAVAILABLE", stage: "guard" });
    expect(payload.message).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reports parse and provider failures by stage", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: "not json" } }] }), { status: 200 }));
    expect((await (await post(baseRequest)).json() as { stage: string }).stage).toBe("parse");
    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const outage = await post(baseRequest);
    expect(outage.status).toBe(503);
    expect((await outage.json() as { stage: string; detail: string }).detail).toBe("network");
  });
});
