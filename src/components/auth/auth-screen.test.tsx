// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a> }));
const actions = vi.hoisted(() => ({
  currentUserAction: vi.fn(async () => ({ user: null, error: "No session" })),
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

import { AuthProvider, BACKEND_MISSING_ERROR } from "@/app/providers";
import { AuthScreen } from "@/components/auth/auth-screen";

function renderScreen() {
  return render(<AuthProvider><AuthScreen /></AuthProvider>);
}

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("sign-in page without InsForge", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_ANON_KEY", "");
  });

  it("explains the missing backend instead of offering a form that cannot work", () => {
    renderScreen();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(BACKEND_MISSING_ERROR);
    expect(alert.textContent).toContain("NEXT_PUBLIC_INSFORGE_URL");
    expect(screen.queryByLabelText("Email")).toBeNull();
    expect(screen.queryByRole("button", { name: "Create account" })).toBeNull();
    expect(screen.queryByText("Local access")).toBeNull();
  });
});

describe("sign-in page with InsForge", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_URL", "https://example.insforge.app");
    vi.stubEnv("NEXT_PUBLIC_INSFORGE_ANON_KEY", "anon");
  });

  it("signs in through InsForge and returns to the requested page", async () => {
    actions.signInAction.mockResolvedValue({ user: { id: "u-1", email: "ann@example.test" }, error: null });
    window.history.replaceState(null, "", "/sign-in?next=%2Fstudio%2Fp1");
    renderScreen();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Email"), "ann@example.test");
    await user.type(screen.getByLabelText("Password"), "secret-1A!");
    await user.click(screen.getAllByRole("button", { name: "Sign in" }).at(-1)!);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/studio/p1"));
    expect(actions.signInAction).toHaveBeenCalledWith("ann@example.test", "secret-1A!");
    expect(screen.getByText("Account access")).toBeTruthy();
  });

  it("shows the server's error and keeps the visitor on the page", async () => {
    actions.signInAction.mockResolvedValue({ user: null, error: "Invalid login credentials" });
    renderScreen();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Email"), "ann@example.test");
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(screen.getAllByRole("button", { name: "Sign in" }).at(-1)!);
    await waitFor(() => expect(screen.getByText("Invalid login credentials")).toBeTruthy());
    expect(router.replace).not.toHaveBeenCalled();
  });
});
