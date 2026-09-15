import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/intervention/route";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { GUIDE_SYSTEM_PROMPT } from "@/lib/guide-prompt";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ cookies: async () => ({}) }));
vi.mock("@insforge/sdk/ssr", () => ({ createServerClient: () => ({ database: { rpc } }) }));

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
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "");
    rpc.mockReset();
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
    expect(payload).toMatchObject({ message: "Inventory has nothing leaving it yet; check what should drain it.", highlightNodeIds: ["inventory"], highlightLinkIds: ["deliveries"], source: "openai", model: "gpt-4o-mini", context: { compacted: false, compactions: 0 } });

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

  it("denies a forged integrated condition when the database assigns no AI", async () => {
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "https://example.invalid");
    rpc.mockResolvedValue({ data: { canEdit: true, condition: "no_ai" }, error: null });
    expect((await post(baseRequest)).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("denies missing access and readonly administrator inspection", async () => {
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "https://example.invalid");
    for (const result of [{ data: null, error: { message: "Forbidden" } }, { data: { canEdit: false, condition: "integrated_ai" }, error: null }]) {
      rpc.mockResolvedValue(result);
      expect((await post(baseRequest)).status).toBe(403);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the saved model instead of client-supplied nodes", async () => {
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "https://example.invalid");
    rpc.mockResolvedValueOnce({ data: { canEdit: true, condition: "integrated_ai", taskVersion: "inventory-v1", nodes, edges }, error: null }).mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce({ data: { enabled: true }, error: null });
    fetchMock.mockResolvedValueOnce(openaiReply({ message: "Look at Inventory.", highlightNodeIds: ["inventory"], highlightLinkIds: [] }));
    expect((await post({ ...baseRequest, nodes: [node("forged", "Forged node", "variable")], edges: [] })).status).toBe(200);
    const content = sentBody(fetchMock).messages.at(-1)?.content;
    expect(content).toContain('"id":"inventory"');
    expect(content).not.toContain('"id":"forged"');
  });

  it("checks the global switch on every request and only calls AI after resuming", async () => {
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "https://example.invalid");
    let enabled = false;
    rpc.mockImplementation(async (name: string) => ({ data: name === "studio_load_project"
      ? { canEdit: true, condition: "integrated_ai", taskVersion: "inventory-v1", nodes, edges }
      : name === "studio_assistance_status" ? { enabled } : null, error: null }));
    const paused = await post(baseRequest);
    expect(paused.status).toBe(503);
    expect(await paused.json()).toMatchObject({ code: "ASSISTANCE_PAUSED" });
    expect(fetchMock).not.toHaveBeenCalled();
    enabled = true;
    fetchMock.mockResolvedValueOnce(openaiReply({ message: "Look at Inventory.", highlightNodeIds: [], highlightLinkIds: [] }));
    expect((await post(baseRequest)).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls.filter(([name]) => name === "studio_assistance_status")).toHaveLength(2);
  });

  it.each([null, {}, { enabled: "true" }, "throw", "error"])("fails closed when assistance status is unavailable: %j", async (status) => {
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "https://example.invalid");
    rpc.mockImplementation(async (name: string) => {
      if (name === "studio_load_project") return { data: { canEdit: true, condition: "integrated_ai", nodes, edges }, error: null };
      if (name !== "studio_assistance_status") return { data: null, error: null };
      if (status === "throw") throw new Error("Offline");
      return { data: status, error: status === "error" ? { message: "Offline" } : null };
    });
    const response = await post(baseRequest);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "ASSISTANCE_STATUS_UNAVAILABLE" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("compacts long history before sending it and returns the working memory", async () => {
    const longHistory = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `${i}: ${"Discuss accumulation. ".repeat(55)}` }));
    fetchMock.mockResolvedValueOnce(openaiReply({ message: "Look at Inventory.", highlightNodeIds: [], highlightLinkIds: [] }));
    const response = await post({ ...baseRequest, history: longHistory });
    const result = await response.json();
    expect(result.context.compacted).toBe(true);
    expect(result.context.history).toHaveLength(6);
    expect(sentBody(fetchMock).messages).toHaveLength(8);
    expect(sentBody(fetchMock).messages.at(-1)?.content).toContain("Earlier conversation excerpts");
  });

  it("rejects oversized model context without calling a provider", async () => {
    const response = await post({ ...baseRequest, nodes: [node("huge", "x".repeat(60_000), "stock")] });
    expect(response.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
