import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  createBrowserClient: vi.fn(),
  createServerClient: vi.fn(),
  disconnect: vi.fn(),
  getCurrentUser: vi.fn(),
  rpc: vi.fn(),
}));
const navigation = vi.hoisted(() => ({ redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }) }));

vi.mock("@insforge/sdk/ssr", () => ({
  createBrowserClient: sdk.createBrowserClient.mockImplementation(() => ({ realtime: { disconnect: sdk.disconnect } })),
  createServerClient: sdk.createServerClient.mockImplementation(() => ({ auth: { getCurrentUser: sdk.getCurrentUser }, database: { rpc: sdk.rpc } })),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({}) }));
vi.mock("next/navigation", () => navigation);

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});
afterEach(() => vi.unstubAllEnvs());

describe("browser InsForge client", () => {
  it("is absent until both public variables are set, then created once and reused", async () => {
    const { getInsForgeBrowserClient } = await import("@/lib/insforge-browser");
    expect(getInsForgeBrowserClient()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "https://example.test");
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_ANON_KEY", "anon");
    const first = getInsForgeBrowserClient();
    expect(first).not.toBeNull();
    expect(getInsForgeBrowserClient()).toBe(first);
    expect(sdk.createBrowserClient).toHaveBeenCalledTimes(1);
  });

  it("disconnects realtime and starts a fresh client after a reset (sign-in or sign-out)", async () => {
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "https://example.test");
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_ANON_KEY", "anon");
    const { getInsForgeBrowserClient, resetInsForgeBrowserClient } = await import("@/lib/insforge-browser");
    const { getInsForgeClient } = await import("@/lib/insforge");
    const first = getInsForgeClient();
    resetInsForgeBrowserClient();
    expect(sdk.disconnect).toHaveBeenCalledTimes(1);
    expect(getInsForgeBrowserClient()).not.toBe(first);
    resetInsForgeBrowserClient();
    resetInsForgeBrowserClient();
    expect(sdk.disconnect).toHaveBeenCalledTimes(2);
  });
});

describe("admin page guard", () => {
  it("sends everyone to the Studio when no backend is configured", async () => {
    const { requireStudioAdmin } = await import("@/lib/admin-server");
    await expect(requireStudioAdmin()).rejects.toThrow("redirect:/studio");
    expect(sdk.createServerClient).not.toHaveBeenCalled();
  });

  it("asks signed-out visitors to sign in", async () => {
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "https://example.test");
    sdk.getCurrentUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    const { requireStudioAdmin } = await import("@/lib/admin-server");
    await expect(requireStudioAdmin()).rejects.toThrow("redirect:/sign-in");
  });

  it("sends signed-in non-admins back to the Studio, and lets admins through", async () => {
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "https://example.test");
    const { requireStudioAdmin } = await import("@/lib/admin-server");
    sdk.getCurrentUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    sdk.rpc.mockResolvedValueOnce({ data: { is_admin: false }, error: null });
    await expect(requireStudioAdmin()).rejects.toThrow("redirect:/studio");
    sdk.rpc.mockResolvedValueOnce({ data: null, error: { message: "denied" } });
    await expect(requireStudioAdmin()).rejects.toThrow("redirect:/studio");
    sdk.rpc.mockResolvedValueOnce({ data: { is_admin: true }, error: null });
    await expect(requireStudioAdmin()).resolves.toBeUndefined();
    expect(sdk.rpc).toHaveBeenLastCalledWith("studio_identity");
  });
});
