import type { GraphNode, GraphEdge } from "@/lib/demo-model";
import type { StudyCondition } from "@/lib/study-environments";
import { getInsForgeBrowserClient } from "@/lib/insforge-browser";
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
export type ProjectRow = { id: string; owner_id: string; title: string; privacy: "private" | "shared"; condition: StudyCondition; task_version: string; research_consent: boolean; revision: number; created_at: string; updated_at: string };
export const PROJECT_COLUMNS = "id,owner_id,title,privacy,condition,task_version,research_consent,revision,created_at,updated_at";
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
export async function recordStudyEvent(id: string, kind: "simulation" | "guide_request", errors?: number) {
  return cloudRpc<void>("studio_record_event", { event_id: crypto.randomUUID(), project_id: id, kind, errors: errors ?? null });
}

/** Realtime carries only invalidations. Always fetch authorised data after one. */
const channelUsers = new Map<string, number>();
export function watchCloud(channel: string, event: string, refresh: () => void, status: (live: boolean) => void) {
  const realtime = cloudClient().realtime;
  channelUsers.set(channel, (channelUsers.get(channel) ?? 0) + 1);
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const changed = (message?: { meta?: { channel?: string } }) => {
    if (!active || (message?.meta?.channel && message.meta.channel !== channel)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { if (active) refresh(); }, 200);
  };
  const connect = async () => {
    try { const result = await realtime.subscribe(channel); if (active) { status(result.ok); if (result.ok) changed(); } }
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
    const remaining = (channelUsers.get(channel) ?? 1) - 1;
    if (remaining) channelUsers.set(channel, remaining);
    else { channelUsers.delete(channel); realtime.unsubscribe(channel); }
    document.removeEventListener("visibilitychange", visible);
  };
}
