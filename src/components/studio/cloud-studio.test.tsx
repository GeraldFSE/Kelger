// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CloudProject } from "@/lib/cloud-projects";

const loadCloudProject = vi.hoisted(() => vi.fn());
const rememberRecentProject = vi.hoisted(() => vi.fn());
vi.mock("@/lib/cloud-projects", () => ({ loadCloudProject }));
vi.mock("@/lib/recent-projects", () => ({ rememberRecentProject }));
vi.mock("@/app/providers", () => ({ useAuth: () => ({ user: { id: "user-1" } }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
// The editor itself is covered elsewhere; here it only reports what it was given.
vi.mock("@/components/studio/studio-session", () => ({
  StudioSession: ({ sessionId, cloudProject }: { sessionId: string; cloudProject: CloudProject }) => <p data-testid="editor">{sessionId}:{cloudProject.title}:{cloudProject.revision}</p>,
}));

import { CloudStudio } from "@/components/studio/cloud-studio";

const project = { sessionId: "p1", title: "Deer", revision: 3, updatedAt: "", nodes: [], edges: [], privacy: "private", condition: "no_ai", taskVersion: "inventory-v1", researchConsent: false, isOwner: true, canEdit: true } satisfies CloudProject;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("opening a project", () => {
  it("shows a loading state, then the editor with the saved cloud project", async () => {
    loadCloudProject.mockResolvedValue(project);
    render(<CloudStudio sessionId="p1" />);
    const loading = screen.getByRole("status");
    expect(loading.textContent).toContain("Loading saved project");
    expect(loading.className).toContain("items-center");
    expect(loading.className).toContain("justify-center");
    expect((await screen.findByTestId("editor")).textContent).toBe("p1:Deer:3");
    expect(loadCloudProject).toHaveBeenCalledWith("p1");
    expect(rememberRecentProject).toHaveBeenCalledWith("user-1", "p1");
  });

  it("explains a missing or private project and links back to the project list", async () => {
    loadCloudProject.mockRejectedValue(new Error("Project unavailable"));
    render(<CloudStudio sessionId="nope" />);
    expect(await screen.findByText("This project does not exist or you do not have access.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to projects" }).getAttribute("href")).toBe("/studio");
    expect(screen.queryByTestId("editor")).toBeNull();
    expect(screen.queryByText(/Local-only/i)).toBeNull();
  });
});
