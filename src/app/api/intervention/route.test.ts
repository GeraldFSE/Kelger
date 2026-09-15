import { expect, it } from "vitest";
import { POST } from "./route";

it("blocks assistant calls while the release switch is off, before processing input", async () => {
  const response = await POST(new Request("http://localhost/api/intervention", { method: "POST", body: "not-json" }));
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ error: "The assistant is temporarily disabled." });
});
