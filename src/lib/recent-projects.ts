const MAX_RECENT_PROJECTS = 12;
export const RECENT_PROJECTS_UPDATED_EVENT = "kelger:recent-projects-updated";

function storageKey(accountId: string) {
  return `kelger:recent-projects:${encodeURIComponent(accountId)}`;
}

export function readRecentProjectIds(accountId: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(accountId)) ?? "[]");
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((id): id is string => typeof id === "string" && id.length > 0))].slice(0, MAX_RECENT_PROJECTS);
  } catch {
    return [];
  }
}

export function rememberRecentProject(accountId: string, projectId: string) {
  try {
    const ids = readRecentProjectIds(accountId).filter((id) => id !== projectId);
    localStorage.setItem(storageKey(accountId), JSON.stringify([projectId, ...ids].slice(0, MAX_RECENT_PROJECTS)));
    window.dispatchEvent(new Event(RECENT_PROJECTS_UPDATED_EVENT));
  } catch {
    // Recent history is a convenience; opening a project must work when storage is unavailable.
  }
}
