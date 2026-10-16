import { getInsForgeClient } from "@/lib/insforge";
import { watchCloud } from "@/lib/cloud-projects";
import { parseEstimationDocument, type EstimationDocument } from "@/lib/estimation-storage";
import { estimationCloudDocument } from "@/lib/estimation-shared-document";
export { estimationCloudDocument } from "@/lib/estimation-shared-document";

export const watchEstimationWorkspace = (projectId: string, changed: () => void) => watchCloud(`studio:${projectId}`, "estimation_changed", changed, live => { if (live) changed(); });
export async function loadEstimationWorkspace(projectId: string): Promise<{ revision: number; document: EstimationDocument } | null> {
  const client = getInsForgeClient();
  if (!client) throw new Error("Cloud storage is unavailable.");
  const { data, error } = await client.database.rpc("studio_load_estimation_workspace_v3", { target_project: projectId });
  if (error) throw new Error(error.message);
  if (!data) return null;
  const saved = data as { revision: number; document: unknown };
  if (!Number.isInteger(saved.revision) || saved.revision < 1) throw new Error("Invalid saved estimation revision.");
  return { revision: saved.revision, document: parseEstimationDocument(saved.document, true) };
}
export async function saveEstimationWorkspace(projectId: string, revision: number, saveId: string, doc: EstimationDocument): Promise<number> {
  const client = getInsForgeClient();
  if (!client) throw new Error("Cloud storage is unavailable.");
  const { data, error } = await client.database.rpc("studio_save_estimation_workspace_v3", { target_project: projectId, expected_revision: revision, save_id: saveId, document: estimationCloudDocument(doc) });
  if (error) throw new Error(error.message);
  if (!Number.isInteger(data) || Number(data) < 1) throw new Error("Invalid estimation save response.");
  return Number(data);
}
