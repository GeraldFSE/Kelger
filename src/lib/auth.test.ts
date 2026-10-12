import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hasInsForgeConfig, normalizeAuthUser, syncPresenceProfile, type AuthUser } from "@/lib/auth";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  };
}

const user: AuthUser = { id: "u-1", email: "learner@example.test", name: "Learner", avatar: "fox", color: "#2DA66E", source: "insforge" };

describe("normalizing an account", () => {
  it("prefers the profile, then metadata, then the email for the name, and validates avatar and colour", () => {
    expect(normalizeAuthUser({ id: "u1", email: "ann@example.test", profile: { name: " Ann ", presence_avatar: "cat", presence_color: "#123456" } }, "insforge"))
      .toEqual({ id: "u1", email: "ann@example.test", name: "Ann", avatar: "cat", color: "#123456", source: "insforge" });
    expect(normalizeAuthUser({ id: "u2", email: "bo@example.test", metadata: { name: "Bo", presence_avatar: "dragon", presence_color: "red" } }, "insforge"))
      .toMatchObject({ name: "Bo", avatar: "person", color: "#E5484D" });
    expect(normalizeAuthUser({ id: "u3", email: "cy@example.test", profile: { name: "  " } }, "insforge")?.name).toBe("cy");
    expect(normalizeAuthUser({ id: "u4", email: "@example.test" }, "insforge")?.name).toBe("Guest");
  });

  it("keeps a profile carried flat on the user", () => {
    expect(normalizeAuthUser(JSON.parse(JSON.stringify(user)), "insforge")).toEqual(user);
  });

  it("rejects anything without a string id and email", () => {
    for (const input of [null, "user", [], { id: 1, email: "a@b.c" }, { id: "x" }]) expect(normalizeAuthUser(input, "insforge")).toBeNull();
  });
});

describe("presence profile", () => {
  let session: ReturnType<typeof memoryStorage>;
  beforeEach(() => {
    session = memoryStorage();
    vi.stubGlobal("window", { sessionStorage: session });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("publishes the presence profile for the session and clears it on sign-out", () => {
    syncPresenceProfile(user);
    expect(Object.fromEntries(session.store)).toEqual({ "utc2704:display-name": "Learner", "utc2704:display-email": user.email, "utc2704:presence-color": "#2DA66E", "utc2704:presence-avatar": "fox" });
    syncPresenceProfile(null);
    expect(session.store.size).toBe(0);
  });
});

describe("without a browser (server rendering)", () => {
  it("does nothing when publishing presence", () => {
    expect(() => syncPresenceProfile(user)).not.toThrow();
  });

  it("reports whether InsForge is configured from both public variables", () => {
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "https://example.test");
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_ANON_KEY", "");
    expect(hasInsForgeConfig()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_ANON_KEY", "anon");
    expect(hasInsForgeConfig()).toBe(true);
    vi.unstubAllEnvs();
  });
});
