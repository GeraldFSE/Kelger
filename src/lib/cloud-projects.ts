import type { GraphNode, GraphEdge } from "@/lib/demo-model";
import type { StudyCondition } from "@/lib/study-environments";
import { getInsForgeBrowserClient } from "@/lib/insforge-browser";
import { acquireRealtimeChannel, isRealtimeChannelMessage } from "@/lib/realtime-channel";
import type { PreviewNode, PreviewEdge, ProjectPreview } from "@/lib/project-preview";

/** Bounded thumbnail reads: no equations, chat, or full model documents. RLS applies. */
export async function loadProjectPreview(id: string): Promise<ProjectPreview> {
  const db = cloudClient().database;
  const [nodes, edges] = await Promise.all([
    db.from("studio_nodes").select("id,label:data->>label,kind:data->>kind,x:data->x,y:data->y").eq("session_id", id).order("id").limit(41),
    db.from("studio_edges").select("id,from_node_id,to_node_id").eq("session_id", id).order("id").limit(121),
  ]);
  if (nodes.error || edges.error) throw new Error(nodes.error?.message || edges.error?.message || "Preview unavailable");
  return { nodes: (nodes.data as PreviewNode[]).slice(0, 40), edges: (edges.data as PreviewEdge[]).slice(0, 120), partial: nodes.data.length > 40 || edges.data.length > 120 };
}

export type CloudProject = {
  sessionId: string; title: string; revision: number; updatedAt: string;
  nodes: GraphNode[]; edges: GraphEdge[]; privacy: "private" | "shared";
  condition: StudyCondition; taskVersion: string; researchConsent: boolean; isOwner: boolean; canEdit: boolean;
  /** Time bounds stored with the project; absent or `{}` until the backend migration and a choice exist. */
  modelSettings?: unknown;
};
export type ProjectRow = { id: string; owner_id: string; title: string; privacy: "private" | "shared"; condition: StudyCondition; task_version: string; research_consent: boolean; revision: number; created_at: string; updated_at: string; creator?: { name: string; avatar: import("@/lib/presence").PresenceAvatarId } };
export const PROJECT_COLUMNS = "id,owner_id,title,privacy,condition,task_version,research_consent,revision,created_at,updated_at";
const CLOUD_REFRESH_DEBOUNCE_MS = 50;
export function cloudClient() {
  const client = getInsForgeBrowserClient();
  if (!client) throw new Error("Cloud storage is not configured.");
  return client;
}
export async function cloudRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await cloudClient().database.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const loadCloudProject = (id: string) => cloudRpc<CloudProject>("studio_load_project", { project_id: id });
export async function deleteCloudProject(id: string) {
  const deleted = await cloudRpc<boolean>("studio_delete_project", { project_id: id });
  if (deleted !== true) throw new Error("Project deletion was not confirmed. Please try again.");
}
/** Tiny authorised probe: own-save invalidations do not download the graph. */
export async function loadCloudRevision(id: string): Promise<number> {
  const { data, error } = await cloudClient().database.from("studio_projects").select("revision").eq("id", id).single();
  if (error) throw new Error(error.message);
  if (!data || !Number.isSafeInteger(data.revision)) throw new Error("Project revision unavailable.");
  return data.revision;
}
export async function loadCloudProjectSettings(id: string): Promise<{ model_settings: unknown; condition: StudyCondition; task_version: string }> {
  const { data, error } = await cloudClient().database.from("studio_projects")
    .select("model_settings,condition,task_version").eq("id", id).single();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Project settings unavailable.");
  return data as { model_settings: unknown; condition: StudyCondition; task_version: string };
}
/**
 * Creates the project and stores its time bounds. The settings go through a
 * second call so a backend that predates the `model_settings` migration still
 * creates the project; the caller keeps a local copy either way.
 */
export async function createCloudProject(id: string, title: string, modelSettings: Record<string, unknown>) {
  await cloudRpc<string>("studio_create_project", { project_id: id, project_title: title });
  try { await configureCloudProject(id, { model_settings: modelSettings }); return { settingsSaved: true }; }
  catch { return { settingsSaved: false }; }
}
export const configureCloudProject = (id: string, settings: Record<string, unknown>) => cloudRpc<void>("studio_configure_project", { project_id: id, settings });
export async function listCloudProjects(page = 0, ownerId?: string, lookAhead = false) {
  let query = cloudClient().database.from("studio_projects").select(PROJECT_COLUMNS).order("updated_at", { ascending: false }).order("id").range(page * 50, page * 50 + (lookAhead ? 50 : 49));
  if (ownerId) query = query.eq("owner_id", ownerId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as ProjectRow[];
}
/** Owned projects plus previously viewed shared projects, with bounded reads and RLS still enforced. */
export async function listRecentCloudProjects(ownerId: string, viewedIds: string[], page = 0) {
  const [ownedWithLookAhead, viewedShared] = await Promise.all([
    listCloudProjects(page, ownerId, true),
    page === 0 ? listViewedSharedProjects(viewedIds) : Promise.resolve([] as ProjectRow[]),
  ]);
  const owned = ownedWithLookAhead.slice(0, 50);
  const rows = await attachPublicCreators(mergeRecentProjectRows(viewedShared, owned));
  return { rows, hasNext: ownedWithLookAhead.length > 50 };
}
export async function attachPublicCreators(rows: ProjectRow[]): Promise<ProjectRow[]> {
  const ownerIds = [...new Set(rows.filter((row) => row.privacy === "shared").map((row) => row.owner_id))];
  if (!ownerIds.length) return rows;
  try {
    const { data, error } = await cloudClient().database.from("studio_public_profiles")
      .select("user_id,display_name,avatar").in("user_id", ownerIds);
    if (error || !data) return rows;
    const profiles = new Map((data as Array<{ user_id: string; display_name: string; avatar: string }>).map((profile) => [profile.user_id, profile]));
    return rows.map((row) => {
      if (row.privacy !== "shared") return row;
      const profile = profiles.get(row.owner_id);
      return profile ? { ...row, creator: { name: profile.display_name, avatar: profile.avatar as import("@/lib/presence").PresenceAvatarId } } : row;
    });
  } catch {
    // Older deployments without this additive profile migration still show projects.
    return rows;
  }
}
export function mergeRecentProjectRows(viewedShared: ProjectRow[], owned: ProjectRow[]) {
  return [...viewedShared, ...owned].filter((row, index, all) => all.findIndex((candidate) => candidate.id === row.id) === index);
}
export function orderViewedSharedProjects(ids: string[], rows: ProjectRow[]) {
  const byId = new Map(rows.filter((row) => row.privacy === "shared").map((row) => [row.id, row]));
  return ids.flatMap((id) => byId.has(id) ? [byId.get(id)!] : []);
}
async function listViewedSharedProjects(viewedIds: string[]) {
  const ids = [...new Set(viewedIds)].slice(0, 12);
  if (!ids.length) return [];
  const { data, error } = await cloudClient().database.from("studio_projects").select(PROJECT_COLUMNS).in("id", ids).eq("privacy", "shared");
  if (error) throw new Error(error.message);
  // Explicitly recheck the privacy field so stale local history never shows a project made private later.
  return orderViewedSharedProjects(ids, data as ProjectRow[]);
}
export async function recordStudyEvent(id: string, kind: "simulation" | "guide_request", errors?: number) {
  return cloudRpc<void>("studio_record_event", { event_id: crypto.randomUUID(), project_id: id, kind, errors: errors ?? null });
}

/** Realtime carries only invalidations. Always fetch authorised data after one. */
export function watchCloud(channel: string, event: string, refresh: () => void, status: (live: boolean) => void) {
  const realtime = cloudClient().realtime;
  const channelLease = acquireRealtimeChannel(realtime, channel);
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const changed = (message?: { meta?: { channel?: string } }) => {
    if (!active || !isRealtimeChannelMessage(channel, message?.meta?.channel)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { if (active) refresh(); }, CLOUD_REFRESH_DEBOUNCE_MS);
  };
  const connect = async () => {
    try { const result = await channelLease.subscribe(); if (active) { status(result.ok); if (result.ok) changed(); } }
    catch { if (active) status(false); }
  };
  const disconnected = () => { if (active) status(false); };
  const visible = () => { if (document.visibilityState === "visible") { changed(); void connect(); } };
  realtime.on(event, changed); realtime.on("connect", connect); realtime.on("disconnect", disconnected); realtime.on("connect_error", disconnected);
  document.addEventListener("visibilitychange", visible);
  void connect();
  return () => {
    active = false; if (timer) clearTimeout(timer);
    realtime.off(event, changed); realtime.off("connect", connect); realtime.off("disconnect", disconnected); realtime.off("connect_error", disconnected);
    channelLease.release();
    document.removeEventListener("visibilitychange", visible);
  };
}
