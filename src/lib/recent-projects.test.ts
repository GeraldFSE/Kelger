// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readRecentProjectIds, rememberRecentProject, RECENT_PROJECTS_UPDATED_EVENT } from "@/lib/recent-projects";

describe("recent project history", () => {
  beforeEach(() => localStorage.clear());

  it("keeps a separate most-recent-first history for each account", () => {
    rememberRecentProject("one", "project-a");
    rememberRecentProject("one", "project-b");
    rememberRecentProject("one", "project-a");
    rememberRecentProject("two", "project-c");

    expect(readRecentProjectIds("one")).toEqual(["project-a", "project-b"]);
    expect(readRecentProjectIds("two")).toEqual(["project-c"]);
  });

  it("notifies an already-open project list when a visit is recorded", () => {
    const onUpdate = vi.fn();
    window.addEventListener(RECENT_PROJECTS_UPDATED_EVENT, onUpdate);

    rememberRecentProject("one", "shared-project");

    expect(onUpdate).toHaveBeenCalledTimes(1);
    window.removeEventListener(RECENT_PROJECTS_UPDATED_EVENT, onUpdate);
  });

  it("limits stored history and ignores malformed data", () => {
    for (let index = 0; index < 15; index += 1) rememberRecentProject("one", `project-${index}`);
    expect(readRecentProjectIds("one")).toHaveLength(12);
    localStorage.setItem("kelger:recent-projects:broken", "not-json");
    expect(readRecentProjectIds("broken")).toEqual([]);
  });
});
