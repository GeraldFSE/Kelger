import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteCloudProject, loadCloudRevision, loadProjectPreview } from "./cloud-projects";

const query = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn(), eq: vi.fn(), single: vi.fn(), order: vi.fn(), limit: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/insforge-browser", () => ({ getInsForgeBrowserClient: () => ({ database: query }) }));
beforeEach(() => {
  vi.clearAllMocks();
  query.from.mockReturnValue(query);
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.order.mockReturnValue(query);
});

describe("project deletion", () => {
  it("sends only the selected id and requires server confirmation", async () => {
    query.rpc.mockResolvedValueOnce({ data: true, error: null });
    await deleteCloudProject("selected-project");
    expect(query.rpc).toHaveBeenCalledWith("studio_delete_project", { project_id: "selected-project" });
    query.rpc.mockResolvedValueOnce({ data: false, error: null });
    await expect(deleteCloudProject("selected-project")).rejects.toThrow("not confirmed");
  });
  it("surfaces denied access without claiming deletion succeeded", async () => {
    query.rpc.mockResolvedValueOnce({ data: null, error: { message: "Not the owner" } });
    await expect(deleteCloudProject("other-project")).rejects.toThrow("Not the owner");
  });
});

describe("project thumbnails", () => {
  it("bounds reads, excludes equations, and indicates truncated previews", async () => {
    query.limit.mockResolvedValueOnce({ data: Array.from({ length: 41 }, (_, i) => ({ id: String(i), label: "Node", x: i, y: 0, kind: "variable" })), error: null }).mockResolvedValueOnce({ data: [], error: null });
    const preview = await loadProjectPreview("project-a");
    expect(preview.nodes).toHaveLength(40);
    expect(preview.partial).toBe(true);
    expect(query.eq).toHaveBeenCalledWith("session_id", "project-a");
    expect(query.limit).toHaveBeenNthCalledWith(1, 41);
    expect(query.limit).toHaveBeenNthCalledWith(2, 121);
    expect(query.select).toHaveBeenCalledWith("id,label:data->>label,kind:data->>kind,x:data->x,y:data->y");
  });
  it("does not disguise a failed preview as an empty canvas", async () => {
    query.limit.mockResolvedValueOnce({ data: null, error: { message: "Forbidden" } }).mockResolvedValueOnce({ data: [], error: null });
    await expect(loadProjectPreview("project-a")).rejects.toThrow("Forbidden");
  });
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
