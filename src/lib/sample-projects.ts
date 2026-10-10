import thuFluFile from "../../thu-flu-sfd.json";
import type { ModelSettings } from "@/lib/model-settings";
import { parseSessionFile } from "@/lib/session-file";
import { rememberLocalSession, writeLocalModelSettings, type SessionPerson } from "@/lib/session-registry";

/**
 * Local-only mode starts with Thu Flu, the Vensim reference model, so it can be
 * compared with Vensim without importing anything. It is seeded once per
 * browser: a project the learner deletes stays deleted.
 */

export const THU_FLU_SAMPLE_ID = "thu-flu-vensim";
export const THU_FLU_SAMPLE_TITLE = "Thu Flu (Vensim)";
/** Vensim's control settings for Thu Flu: months 0 to 6 at a time step of 1/16. */
export const THU_FLU_SETTINGS: ModelSettings = { timeUnit: "month", initialTime: 0, finalTime: 6, timeStep: 0.0625 };

const SEEDED_KEY = "utc2704:samples-seeded";
const SNAPSHOT_KEY = `utc2704:session:${encodeURIComponent(THU_FLU_SAMPLE_ID)}`;

/** Adds the Thu Flu project to this browser's local projects the first time; returns whether it did. */
export function seedLocalSampleProjects(storage: Storage | undefined = typeof window === "undefined" ? undefined : window.localStorage, creator?: SessionPerson): boolean {
  if (!storage) return false;
  try {
    const seeded: unknown = JSON.parse(storage.getItem(SEEDED_KEY) ?? "[]");
    if (Array.isArray(seeded) && seeded.includes(THU_FLU_SAMPLE_ID)) return false;
    // Never overwrite a project that is already there (for example one restored from a backup).
    if (!storage.getItem(SNAPSHOT_KEY)) {
      const parsed = parseSessionFile(thuFluFile as unknown);
      if (!parsed.ok) return false;
      const updatedAt = new Date().toISOString();
      storage.setItem(SNAPSHOT_KEY, JSON.stringify({ sessionId: THU_FLU_SAMPLE_ID, title: THU_FLU_SAMPLE_TITLE, nodes: parsed.value.nodes, edges: parsed.value.edges, revision: 0, updatedAt }));
      writeLocalModelSettings(THU_FLU_SAMPLE_ID, THU_FLU_SETTINGS);
      rememberLocalSession({ sessionId: THU_FLU_SAMPLE_ID, title: THU_FLU_SAMPLE_TITLE, updatedAt, nodeCount: parsed.value.nodes.length, edgeCount: parsed.value.edges.length, ...(creator ? { createdBy: creator, members: [creator] } : {}) });
    }
    storage.setItem(SEEDED_KEY, JSON.stringify([...(Array.isArray(seeded) ? seeded : []), THU_FLU_SAMPLE_ID]));
    return true;
  } catch {
    // Storage can be unavailable (private mode); the dashboard simply starts empty.
    return false;
  }
}
