import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadCloudRevision } from "./cloud-projects";

const query = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn(), eq: vi.fn(), single: vi.fn() }));
vi.mock("@/lib/insforge-browser", () => ({ getInsForgeBrowserClient: () => ({ database: query }) }));
beforeEach(() => {
  vi.clearAllMocks();
  query.from.mockReturnValue(query);
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
});
describe("cloud revision probe", () => {
  it("reads only one project's revision, never the graph", async () => {
    query.single.mockResolvedValue({ data: { revision: 42 }, error: null });
    expect(await loadCloudRevision("project-a")).toBe(42);
    expect(query.from).toHaveBeenCalledWith("studio_projects");
    expect(query.select).toHaveBeenCalledWith("revision");
    expect(query.eq).toHaveBeenCalledWith("id", "project-a");
    expect(query.single).toHaveBeenCalledTimes(1);
  });
  it.each([null, {}, { revision: "42" }, { revision: NaN }])("rejects unavailable/invalid revisions %j", async data => {
    query.single.mockResolvedValue({ data, error: null });
    await expect(loadCloudRevision("project-a")).rejects.toThrow("Project revision unavailable");
  });
  it("surfaces access and network failures instead of treating them as unchanged", async () => {
    query.single.mockResolvedValue({ data: null, error: { message: "Forbidden" } });
    await expect(loadCloudRevision("project-a")).rejects.toThrow("Forbidden");
  });
});
