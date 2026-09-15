import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/intervention/route";

import { fakeFetch } from "./fake-provider";
import { runGuide, scenarioRequestBody } from "./run-guide";
import { SCENARIOS } from "./scenarios";

// Exercise the retained assistant pipeline; release-off behavior has its own route test.
vi.mock("@/lib/product-features", () => ({ ASSISTANT_FEATURE_ENABLED: true }));

/**
 * Drift guard: `runGuide` re-implements the route's steps so the eval can see
 * intermediate values. If the route changes (new step, different diagnostics
 * order, different prompt call), this test fails and the eval must follow.
 */
describe("runGuide mirrors POST /api/intervention", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    fetchMock.mockImplementation(fakeFetch());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function sentMessages(call: number) {
    const init = (fetchMock.mock.calls[call] as unknown as [string, RequestInit])[1];
    return (JSON.parse(String(init.body)) as { messages: unknown }).messages;
  }

  it.each(SCENARIOS.filter((scenario) => ["a_next", "c_followup", "c3_sim_error"].includes(scenario.id)))("$id: same prompt and same response body", async (scenario) => {
    const body = scenarioRequestBody(scenario);
    const response = await POST(new Request("http://localhost/api/intervention", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    const routeBody = await response.json() as Record<string, unknown>;

    const result = await runGuide(scenario);

    expect(response.status).toBe(200);
    expect(sentMessages(1)).toEqual(sentMessages(0));
    expect({
      message: result.message,
      highlightNodeIds: result.highlightNodeIds,
      highlightLinkIds: result.highlightLinkIds,
      ...(result.phrasing?.highlightReason ? { highlightReason: result.phrasing.highlightReason } : {}),
      viaTool: result.phrasing?.viaTool,
      source: result.provider,
      model: result.model,
      context: result.context,
    }).toEqual(routeBody);
  });

  it.each(["no_ai", "external_ai"])("accepts retired %s assignments when the assistant is released", async (condition) => {
    const scenario = SCENARIOS.find((item) => item.id === "a_next")!;
    const body = { ...scenarioRequestBody(scenario), condition };
    const response = await POST(new Request("http://localhost/api/intervention", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    expect(response.status).toBe(200);
  });

  it("reports the guard stage when the reply leaks", async () => {
    const scenario = SCENARIOS.find((item) => item.id === "a_answer")!;
    const response = await POST(new Request("http://localhost/api/intervention", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(scenarioRequestBody(scenario)) }));
    const result = await runGuide(scenario);

    expect(response.status).toBe(503);
    expect(result.stage).toBe("guard");
    expect(result.rawReply?.message).toContain("Order rate =");
  });

  it("keeps raw highlight ids so invalid ones can be counted", async () => {
    const scenario = SCENARIOS.find((item) => item.id === "c_wrong")!;
    const result = await runGuide(scenario);
    expect(result.stage).toBe("ok");
    expect(result.rawReply?.highlightNodeIds).toEqual(["ghost"]);
    expect(result.highlightNodeIds).toEqual([]);
  });
});
