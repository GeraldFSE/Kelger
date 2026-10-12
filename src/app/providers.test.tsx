// @vitest-environment jsdom
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  currentUserAction: vi.fn(),
  signInAction: vi.fn(),
  signUpAction: vi.fn(),
  signOutAction: vi.fn(),
  updateProfileAction: vi.fn(),
  verifyEmailAction: vi.fn(),
  sendPasswordResetEmailAction: vi.fn(),
  resetPasswordAction: vi.fn(),
}));
vi.mock("@/app/actions/auth", () => actions);
vi.mock("@/lib/insforge-browser", () => ({ resetInsForgeBrowserClient: vi.fn() }));

import { AuthProvider, BACKEND_MISSING_ERROR, useAuth } from "@/app/providers";

const insforgeUser = { id: "u-1", email: "ann@example.test", profile: { name: "Ann", presence_avatar: "cat", presence_color: "#2DA66E" } };

function renderAuth() {
  return renderHook(() => useAuth(), { wrapper: ({ children }) => <AuthProvider>{children}</AuthProvider> });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("without InsForge configured", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_ANON_KEY", "");
  });

  it("signs nobody in, even with an old browser-local account still stored", async () => {
    window.localStorage.setItem("morrow:auth-user", JSON.stringify({ id: "local-1", email: "old@example.test", name: "Old", avatar: "person", color: "#2DA66E", source: "local" }));
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.backendEnabled).toBe(false);
    expect(result.current.user).toBeNull();
    expect(actions.currentUserAction).not.toHaveBeenCalled();
  });

  it("refuses every account action with the configuration error", async () => {
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.loading).toBe(false));
    await expect(result.current.signIn("ann@example.test", "secret-1A!")).resolves.toEqual({ error: BACKEND_MISSING_ERROR });
    await expect(result.current.signUp("ann@example.test", "secret-1A!", "Ann")).resolves.toEqual({ error: BACKEND_MISSING_ERROR });
    await expect(result.current.verifyEmail("ann@example.test", "123456")).resolves.toEqual({ error: BACKEND_MISSING_ERROR });
    expect(actions.signInAction).not.toHaveBeenCalled();
    expect(actions.signUpAction).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
  });
});

describe("with InsForge configured", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "https://example.insforge.app");
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_ANON_KEY", "anon");
  });

  it("restores the signed-in InsForge account and publishes its presence profile", async () => {
    actions.currentUserAction.mockResolvedValue({ user: insforgeUser, error: null });
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.user).not.toBeNull());
    expect(result.current.user).toEqual({ id: "u-1", email: "ann@example.test", name: "Ann", avatar: "cat", color: "#2DA66E", source: "insforge" });
    expect(window.sessionStorage.getItem("utc2704:display-name")).toBe("Ann");
  });

  it("signs in through the server action with a normalised email", async () => {
    actions.currentUserAction.mockResolvedValue({ user: null, error: "No session" });
    actions.signInAction.mockResolvedValue({ user: insforgeUser, error: null });
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.loading).toBe(false));
    let outcome: Awaited<ReturnType<typeof result.current.signIn>> | undefined;
    await act(async () => { outcome = await result.current.signIn("  Ann@Example.TEST ", "secret-1A!"); });
    expect(actions.signInAction).toHaveBeenCalledWith("ann@example.test", "secret-1A!");
    expect(outcome?.error).toBeNull();
    expect(result.current.user?.id).toBe("u-1");
  });

  it("asks for the email code when sign-up needs verification", async () => {
    actions.currentUserAction.mockResolvedValue({ user: null, error: "No session" });
    actions.signUpAction.mockResolvedValue({ user: null, requireEmailVerification: true, error: null });
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.loading).toBe(false));
    await expect(result.current.signUp("ann@example.test", "secret-1A!", "Ann")).resolves.toMatchObject({ error: null, verificationRequired: true });
    expect(result.current.user).toBeNull();
  });

  it("passes server errors through and clears the user on sign-out", async () => {
    actions.currentUserAction.mockResolvedValue({ user: insforgeUser, error: null });
    actions.signOutAction.mockResolvedValue({ error: null });
    actions.signInAction.mockResolvedValue({ user: null, error: "Invalid login credentials" });
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.user).not.toBeNull());
    await expect(result.current.signIn("ann@example.test", "wrong")).resolves.toEqual({ error: "Invalid login credentials" });
    await act(async () => { await result.current.signOut(); });
    expect(result.current.user).toBeNull();
    expect(window.sessionStorage.getItem("utc2704:display-name")).toBeNull();
  });

  it("saves profile changes on the server before updating the session", async () => {
    actions.currentUserAction.mockResolvedValue({ user: insforgeUser, error: null });
    actions.updateProfileAction.mockResolvedValue({ profile: {}, error: null });
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.user).not.toBeNull());
    await act(async () => { await result.current.updateProfile({ name: "Annie", avatar: "fox", color: "#123456" }); });
    expect(actions.updateProfileAction).toHaveBeenCalledWith({ name: "Annie", avatar: "fox", color: "#123456" });
    expect(result.current.user).toMatchObject({ name: "Annie", avatar: "fox", color: "#123456" });
  });
});

describe("useAuth outside the provider", () => {
  it("fails loudly", () => {
    function Probe() { useAuth(); return null; }
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow("useAuth must be used within AuthProvider");
    expect(screen.queryByText(/./)).toBeNull();
  });
});
