import { beforeEach, expect, it, vi } from "vitest";
import { currentUserAction, verifyEmailAction } from "./auth";

const verify = vi.hoisted(() => vi.fn());
const current = vi.hoisted(() => vi.fn());
const upsert = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ cookies: async () => ({}) }));
vi.mock("@insforge/sdk/ssr", () => ({ createAuthActions: () => ({ verifyEmail: verify }), createServerClient: () => ({ auth: { getCurrentUser: current }, database: { from: () => ({ upsert }) } }) }));
beforeEach(() => { verify.mockReset(); current.mockReset(); upsert.mockReset().mockResolvedValue({ error: null }); });

it("restores the user through the cookie-owning server without leaking tokens", async () => {
  current.mockResolvedValue({ data: { user: { id: "u1", email: "learner@example.com", profile: { name: "Learner", presence_avatar: "fox" } }, accessToken: "secret" }, error: null });
  const result = await currentUserAction();
  expect(result.user?.id).toBe("u1");
  expect(JSON.stringify(result)).not.toContain("secret");
  expect(upsert).toHaveBeenCalledWith([expect.objectContaining({ user_id: "u1", display_name: "Learner", avatar: "fox" })], { onConflict: "user_id" });
  expect(JSON.stringify(upsert.mock.calls)).not.toContain("learner@example.com");
});

it("rejects malformed codes before calling the auth service", async () => {
  for (const code of ["", "12345", "1234567", "abcdef"]) {
    expect((await verifyEmailAction("learner@example.com", code)).error).toBeTruthy();
  }
  expect(verify).not.toHaveBeenCalled();
});
it("verifies through the cookie-owning action and never returns session tokens", async () => {
  verify.mockResolvedValue({ data: { user: { id: "u1", email: "learner@example.com", profile: { name: "Learner" } }, accessToken: "private-token" }, error: null });
  const result = await verifyEmailAction(" Learner@example.com ", "012345");
  expect(verify).toHaveBeenCalledWith({ email: "learner@example.com", otp: "012345" });
  expect(result.user?.profile).toEqual({ name: "Learner" });
  expect(result.error).toBeNull();
  expect(JSON.stringify(result)).not.toContain("private-token");
});
it("keeps invalid or expired verification attempts signed out", async () => {
  verify.mockResolvedValue({ data: null, error: { message: "Invalid or expired code" } });
  expect(await verifyEmailAction("learner@example.com", "012345")).toEqual({ user: null, error: "Invalid or expired code" });
});
