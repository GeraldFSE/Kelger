import type { GuideChatTurn, GuideResponse, StudyCondition } from "@/lib/guide";
import type { ConversationMemory } from "@/lib/assistant-context";

/** Only the live view is short; the full transcript stays in IndexedDB. */
export const MAX_ASSISTANT_TURNS = 12;
export const ASSISTANT_HISTORY_VERSION = 2;
type AssistantKind = "question" | "step" | "simulation";

export type AssistantTurn =
  | { id: string; role: "learner"; kind: AssistantKind; text: string; at: string }
  | { id: string; role: "guide"; text: string; highlightNames: string[]; highlightReason?: string; source: GuideResponse["source"]; model: string; at: string };

export type AssistantHistory = {
  deletedIds?: string[];
  thread: AssistantTurn[];
  history: GuideChatTurn[];
  context?: ConversationMemory;
};

type StoredAssistantHistory = AssistantHistory & {
  version: typeof ASSISTANT_HISTORY_VERSION;
  condition: StudyCondition;
};

const SOURCES: GuideResponse["source"][] = ["openai", "gemini", "ollama"];
const KINDS: AssistantKind[] = ["question", "step", "simulation"];

export function assistantHistoryKey(sessionId: string) {
  return `utc2704:assistant-history:${encodeURIComponent(sessionId)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCondition(value: unknown): value is StudyCondition {
  return value === "no_ai" || value === "external_ai" || value === "integrated_ai";
}

function normalizeHistory(value: unknown): GuideChatTurn[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is { role: "user" | "assistant"; content: string } => (
      isRecord(item)
      && (item.role === "user" || item.role === "assistant")
      && typeof item.content === "string"
    ))
    .map((item) => ({ role: item.role, content: item.content.trim().slice(0, 1200) }))
    .filter((item) => item.content.length > 0)
    .slice(-128);
}

function normalizeThread(value: unknown): AssistantTurn[] {
  if (!Array.isArray(value)) return [];
  const turns: AssistantTurn[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id || typeof item.text !== "string" || typeof item.at !== "string") continue;
    if (item.role === "learner" && typeof item.kind === "string" && KINDS.includes(item.kind as AssistantKind)) {
      const text = item.text.trim();
      if (text) turns.push({ id: item.id, role: "learner", kind: item.kind as AssistantKind, text, at: item.at });
      continue;
    }
    if (
      item.role === "guide"
      && Array.isArray(item.highlightNames)
      && item.highlightNames.every((name) => typeof name === "string")
      && SOURCES.includes(item.source as GuideResponse["source"])
      && typeof item.model === "string"
    ) {
      const text = item.text.trim();
      if (text) turns.push({
        id: item.id,
        role: "guide",
        text,
        highlightNames: item.highlightNames.filter((name): name is string => typeof name === "string").slice(0, 16),
        ...(typeof item.highlightReason === "string" && item.highlightReason.trim() ? { highlightReason: item.highlightReason.trim().slice(0, 160) } : {}),
        source: item.source as GuideResponse["source"],
        model: item.model.slice(0, 160),
        at: item.at,
      });
    }
  }
  return turns;
}

function readLegacyHistory(sessionId: string): unknown {
  try {
    const raw = window.localStorage.getItem(assistantHistoryKey(sessionId));
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function normalizeStored(value: unknown, condition: StudyCondition): AssistantHistory {
  if (!isRecord(value) || ![1, ASSISTANT_HISTORY_VERSION].includes(value.version as number) || value.condition !== condition) return { thread: [], history: [] };
  const context = isRecord(value.context) && typeof value.context.summary === "string" && typeof value.context.compactions === "number" && Number.isFinite(value.context.compactions)
    ? { summary: value.context.summary.slice(0, 3600), compactions: Math.max(0, Math.floor(value.context.compactions)) } : undefined;
  return { thread: normalizeThread(value.thread), history: normalizeHistory(value.history), ...(Array.isArray(value.deletedIds) ? { deletedIds: value.deletedIds.filter((id): id is string => typeof id === "string") } : {}), ...(context ? { context } : {}) };
}

function openHistoryDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open("utc2704-assistant", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("conversations");
    };
    request.onerror = () => reject(request.error);
    let blocked = false;
    request.onblocked = () => { blocked = true; reject(new Error("Chat storage is blocked by another tab.")); };
    request.onsuccess = () => {
      const database = request.result;
      if (blocked) { database.close(); return; }
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });
}

// Preserve invocation order, even when several saves arrive while opening IndexedDB.
let pending: Promise<unknown> = Promise.resolve();
function inOrder<T>(operation: () => Promise<T>): Promise<T> {
  const result = pending.then(operation, operation);
  pending = result.catch(() => undefined);
  return result;
}

export function readAssistantHistory(sessionId: string, condition: StudyCondition): Promise<AssistantHistory> {
  if (typeof window === "undefined" || condition !== "integrated_ai") return Promise.resolve({ thread: [], history: [] });
  return inOrder(async () => {
    const database = await openHistoryDatabase();
    try {
      return await new Promise<AssistantHistory>((resolve, reject) => {
        // Import only if absent, in the same transaction as the read. The legacy
        // copy remains a recovery backup, but is never consulted after migration.
        const transaction = database.transaction("conversations", "readwrite");
        const store = transaction.objectStore("conversations");
        const request = store.get(assistantHistoryKey(sessionId));
        let history: AssistantHistory = { thread: [], history: [] };
        request.onsuccess = () => {
          const value = request.result ?? readLegacyHistory(sessionId);
          history = normalizeStored(value, condition);
          if (request.result === undefined) store.put({ version: ASSISTANT_HISTORY_VERSION, condition, ...history }, assistantHistoryKey(sessionId));
        };
        transaction.oncomplete = () => resolve(history);
        transaction.onabort = () => reject(transaction.error ?? new Error("Could not load chat history."));
        transaction.onerror = () => reject(transaction.error);
      });
    } finally { database.close(); }
  });
}

export function writeAssistantHistory(sessionId: string, condition: StudyCondition, thread: AssistantTurn[], history: GuideChatTurn[], context?: ConversationMemory, deletion?: string | "all"): Promise<void> {
  if (typeof window === "undefined" || condition !== "integrated_ai") return Promise.resolve();
  const payload: StoredAssistantHistory = {
    version: ASSISTANT_HISTORY_VERSION,
    condition,
    thread: normalizeThread(thread),
    history: normalizeHistory(history),
    ...(context ? { context } : {}),
  };
  return inOrder(async () => {
    const database = await openHistoryDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction("conversations", "readwrite");
        const store = transaction.objectStore("conversations");
        const key = assistantHistoryKey(sessionId);
        const request = store.get(key);
        request.onsuccess = () => {
          const previous = normalizeStored(request.result, condition);
          // A stale tab cannot erase messages saved by another tab.
          const turns = new Map(previous.thread.map(turn => [turn.id, turn]));
          for (const turn of payload.thread) turns.set(turn.id, turn);
          const deletedIds = new Set(previous.deletedIds ?? []);
          if (deletion === "all") for (const id of turns.keys()) deletedIds.add(id);
          else if (deletion) deletedIds.add(deletion);
          const stale = payload.thread.some(turn => deletedIds.has(turn.id));
          const remaining = [...turns.values()].filter(turn => !deletedIds.has(turn.id)).sort((a, b) => a.at.localeCompare(b.at));
          // Rebuild memory on deletion (or stale-tab writes) so removed text
          // cannot survive in compacted summaries or prompt history.
          const cleaned = deletion || stale ? {
            history: normalizeHistory(remaining.map(turn => ({ role: turn.role === "learner" ? "user" : "assistant", content: turn.text }))),
            context: { summary: "", compactions: 0 },
          } : {};
          store.put({ ...payload, ...cleaned, ...(deletedIds.size ? { deletedIds: [...deletedIds] } : {}), thread: remaining }, key);
        };
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error ?? new Error("Could not save chat history."));
        transaction.onerror = () => reject(transaction.error);
      });
    } finally { database.close(); }
  });
}
