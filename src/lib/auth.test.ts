import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  LOCAL_ACCOUNT_KEY, LOCAL_AUTH_KEY, LOCAL_CREDENTIAL_KEY,
  clearLocalAuthUser, createLocalAuthUser, hasInsForgeConfig, hashLocalPassword, normalizeAuthUser,
  readLocalAccountUser, readLocalAuthUser, readLocalCredential, syncPresenceProfile,
  writeLocalAccountUser, writeLocalAuthUser, writeLocalCredential, type AuthUser,
} from "@/lib/auth";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  };
}

const user: AuthUser = { id: "local-1", email: "learner@example.test", name: "Learner", avatar: "fox", color: "#2DA66E", source: "local" };

describe("normalizing an account", () => {
  it("prefers the profile, then metadata, then the email for the name, and validates avatar and colour", () => {
    expect(normalizeAuthUser({ id: "u1", email: "ann@example.test", profile: { name: " Ann ", presence_avatar: "cat", presence_color: "#123456" } }, "insforge"))
      .toEqual({ id: "u1", email: "ann@example.test", name: "Ann", avatar: "cat", color: "#123456", source: "insforge" });
    expect(normalizeAuthUser({ id: "u2", email: "bo@example.test", metadata: { name: "Bo", presence_avatar: "dragon", presence_color: "red" } }, "local"))
      .toMatchObject({ name: "Bo", avatar: "person", color: "#E5484D" });
    expect(normalizeAuthUser({ id: "u3", email: "cy@example.test", profile: { name: "  " } }, "local")?.name).toBe("cy");
    expect(normalizeAuthUser({ id: "u4", email: "@example.test" }, "local")?.name).toBe("Guest");
  });

  it("restores a local account's saved name, avatar and colour (they were lost on reload before)", () => {
    expect(normalizeAuthUser(JSON.parse(JSON.stringify(user)), "local")).toEqual(user);
  });

  it("rejects anything without a string id and email", () => {
    for (const input of [null, "user", [], { id: 1, email: "a@b.c" }, { id: "x" }]) expect(normalizeAuthUser(input, "local")).toBeNull();
  });

  it("creates local accounts named after the email", () => {
    const created = createLocalAuthUser("dee@example.test");
    expect(created).toMatchObject({ email: "dee@example.test", name: "dee", avatar: "person", source: "local" });
    expect(created.id).toMatch(/^local-/);
    expect(createLocalAuthUser("dee@example.test").id).not.toBe(created.id);
  });
});

describe("local account storage", () => {
  let local: ReturnType<typeof memoryStorage>;
  let session: ReturnType<typeof memoryStorage>;
  beforeEach(() => {
    local = memoryStorage();
    session = memoryStorage();
    vi.stubGlobal("window", { localStorage: local, sessionStorage: session, crypto: webcrypto });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("writes, reads and clears the signed-in user", () => {
    expect(readLocalAuthUser()).toBeNull();
    writeLocalAuthUser(user);
    expect(readLocalAuthUser()).toEqual(user);
    clearLocalAuthUser();
    expect(readLocalAuthUser()).toBeNull();
  });

  it("reads the remembered account, falling back to the signed-in user saved by older versions", () => {
    writeLocalAuthUser(user);
    expect(readLocalAccountUser()).toEqual(user);
    writeLocalAccountUser({ ...user, name: "Renamed" });
    expect(readLocalAccountUser()?.name).toBe("Renamed");
  });

  it("stores the password hash only when every field is present", () => {
    expect(readLocalCredential()).toBeNull();
    writeLocalCredential({ userId: "local-1", email: user.email, passwordHash: "abc" });
    expect(readLocalCredential()).toEqual({ userId: "local-1", email: user.email, passwordHash: "abc" });
    local.setItem(LOCAL_CREDENTIAL_KEY, JSON.stringify({ userId: "local-1" }));
    expect(readLocalCredential()).toBeNull();
  });

  it("ignores corrupt stored data instead of failing sign-in", () => {
    local.setItem(LOCAL_AUTH_KEY, "{oops");
    local.setItem(LOCAL_ACCOUNT_KEY, "{oops");
    local.setItem(LOCAL_CREDENTIAL_KEY, "{oops");
    expect(readLocalAuthUser()).toBeNull();
    expect(readLocalAccountUser()).toBeNull();
    expect(readLocalCredential()).toBeNull();
  });

  it("keeps working when storage refuses writes", () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("blocked"); } }, sessionStorage: session });
    expect(() => { writeLocalAuthUser(user); writeLocalAccountUser(user); writeLocalCredential({ userId: "x", email: "y", passwordHash: "z" }); clearLocalAuthUser(); }).not.toThrow();
  });

  it("hashes passwords with SHA-256 so the plain password is never stored", async () => {
    expect(await hashLocalPassword("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("publishes the presence profile for the session and clears it on sign-out", () => {
    syncPresenceProfile(user);
    expect(Object.fromEntries(session.store)).toEqual({ "utc2704:display-name": "Learner", "utc2704:display-email": user.email, "utc2704:presence-color": "#2DA66E", "utc2704:presence-avatar": "fox" });
    syncPresenceProfile(null);
    expect(session.store.size).toBe(0);
  });
});

describe("without a browser (server rendering)", () => {
  it("reads nothing, writes nothing and cannot hash", async () => {
    expect(readLocalAuthUser()).toBeNull();
    expect(readLocalAccountUser()).toBeNull();
    expect(readLocalCredential()).toBeNull();
    expect(() => { writeLocalAuthUser(user); writeLocalAccountUser(user); writeLocalCredential({ userId: "x", email: "y", passwordHash: "z" }); clearLocalAuthUser(); syncPresenceProfile(user); }).not.toThrow();
    expect(await hashLocalPassword("abc")).toBeNull();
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
