"use client";

import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import { estimationCloudDocument, loadEstimationWorkspace, saveEstimationWorkspace, watchEstimationWorkspace } from "@/lib/estimation-cloud";
import { estimationDocumentKey as key, keepEstimationSelection, mergeEstimationDocuments, restoreMatchingEstimationReports } from "@/lib/estimation-sync";
import { emptyEstimation, parseEstimationDocument, readEstimation, writeEstimation, type EstimationDocument } from "@/lib/estimation-storage";

type Attempt = { id: string; revision: number; document: EstimationDocument };
type Confirmed = { revision: number; document: EstimationDocument };
type Controller = { schedule: (doc: EstimationDocument) => void; flush: () => Promise<boolean>; retry: () => void; reload: () => Promise<void>; confirm: () => Promise<Confirmed | null> };

/** Project-wide realtime state, three-way reconciliation and per-device recovery. */
export function useEstimationWorkspace(accountId: string, projectId: string, canEdit = true) {
  const [doc, setState] = useState<EstimationDocument>(emptyEstimation), current = useRef(doc);
  const scope = JSON.stringify([accountId, projectId, canEdit]);
  const [loadedFor, setLoadedFor] = useState(""), [storage, setStorage] = useState("Loading saved estimation…"), [storageError, setStorageError] = useState("");
  const ready = loadedFor === scope;
  const controller = useRef<Controller | null>(null);
  const setDoc = useCallback((update: SetStateAction<EstimationDocument>) => {
    const next = typeof update === "function" ? update(current.current) : update;
    current.current = next; setState(next); controller.current?.schedule(next);
  }, []);

  useEffect(() => {
    let live = true, loaded = false, blocked = false, revision = 0;
    let latest = emptyEstimation(), base = emptyEstimation(), attempt: Attempt | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined, deadline: ReturnType<typeof setTimeout> | undefined;
    let request: Promise<boolean> | null = null, refreshing: Promise<void> | null = null, refreshAgain = false;
    const status = (message: string, error = "") => { if (live) { setStorage(message); setStorageError(error); } };
    const publish = (value: EstimationDocument) => { latest = value; if (live) { current.current = value; setState(value); } };
    const dirty = () => key(latest) !== key(base);
    const cache = async (pending: boolean) => {
      try { await writeEstimation(accountId, projectId, { ...latest, cloud: { scope: "shared", revision, pending, ...(pending ? { base: estimationCloudDocument(base) } : {}) } }); }
      catch { /* Confirmed database writes remain authoritative when device storage is unavailable. */ }
    };
    const fail = async (error: unknown) => {
      blocked = true; await cache(true);
      status("Not saved to cloud", error instanceof Error ? error.message : "Could not sync estimation. Your data is kept on this device.");
    };
    const acceptRemote = (remote: Confirmed | null) => {
      const incoming = remote?.document ?? emptyEstimation();
      const next = dirty() ? mergeEstimationDocuments(base, latest, incoming) : keepEstimationSelection(incoming, latest);
      revision = remote?.revision ?? 0; base = incoming; attempt = null; publish(next);
    };
    const flush = async (): Promise<boolean> => {
      clearTimeout(timer); clearTimeout(deadline); deadline = undefined;
      if (!loaded || blocked || !canEdit) return false;
      if (request) { const saved = await request; return saved && dirty() ? flush() : saved; }
      if (!attempt && !dirty()) return true;
      // Assign the in-flight promise before a save can synchronously trigger a realtime callback.
      request = Promise.resolve().then(async () => {
        let rebases = 0;
        try {
          while (attempt || dirty()) {
            attempt ??= { id: crypto.randomUUID(), revision, document: latest };
            status("Saving estimation…");
            try {
              revision = await saveEstimationWorkspace(projectId, attempt.revision, attempt.id, attempt.document);
              base = attempt.document; attempt = null;
              await cache(dirty());
            } catch (error) {
              if (!(error instanceof Error) || !error.message.includes("ESTIMATION_REVISION_CONFLICT") || ++rebases > 3) throw error;
              acceptRemote(await loadEstimationWorkspace(projectId));
            }
          }
          status("Saved to cloud"); return true;
        } catch (error) { await fail(error); return false; }
      });
      try { return await request; } finally { request = null; }
    };
    const refresh = async (): Promise<void> => {
      refreshAgain = true;
      if (!loaded || blocked) return;
      if (refreshing) return refreshing;
      refreshing = Promise.resolve().then(async () => {
        try {
          do {
            refreshAgain = false;
            if (request) await request;
            if (blocked || !live) return;
            const remote = await loadEstimationWorkspace(projectId);
            if (!live || blocked || !remote || remote.revision <= revision) continue;
            acceptRemote(remote); await cache(dirty());
            if (dirty() && canEdit) void flush(); else status("Saved to cloud");
          } while (refreshAgain && live);
        } catch (error) { await fail(error); }
      });
      try { await refreshing; } finally { refreshing = null; }
    };
    const load = async (replace = false) => {
      try {
        const local = replace ? null : await readEstimation(accountId, projectId).catch(() => null);
        const remote = await loadEstimationWorkspace(projectId);
        if (!live) return;
        revision = remote?.revision ?? 0; base = remote?.document ?? emptyEstimation();
        latest = keepEstimationSelection(base, local ?? base);
        const pendingLocal = local?.cloud?.pending && local.cloud.scope === "shared";
        if (pendingLocal && local) {
          latest = local;
          if (key(local) === key(base)) latest = keepEstimationSelection(base, local);
          else if (local.cloud?.base) latest = mergeEstimationDocuments(parseEstimationDocument(local.cloud.base, true), local, base);
          else if (local.cloud?.revision !== revision) throw new Error("ESTIMATION_REVISION_CONFLICT: newer shared estimation exists. Export your setup before loading the shared version.");
        } else if (!remote && local && canEdit) latest = local;
        // Keep pre-sharing personal recovery data without publishing it over an existing shared setup.
        if (local && local.cloud?.scope !== "shared" && remote) {
          await writeEstimation(accountId, `${projectId}:personal-before-sharing`, local).catch(() => {});
          if (canEdit) latest = restoreMatchingEstimationReports(latest, local);
        }
        loaded = true; blocked = false; attempt = null; publish(latest); setLoadedFor(scope);
        status(remote ? "Saved to cloud" : "No saved estimation yet");
        await cache(dirty());
        if (dirty() && canEdit) void flush();
        if (refreshAgain) void refresh();
      } catch (error) {
        if (!live) return;
        const local = await readEstimation(accountId, projectId).catch(() => null);
        if (local) publish(local);
        loaded = false; blocked = true; setLoadedFor(scope);
        status("Cloud load failed", error instanceof Error ? error.message : "Could not load shared estimation.");
      }
    };
    const handle: Controller = {
      schedule(value) {
        latest = value; void cache(dirty() || blocked);
        if (!loaded || blocked || !dirty()) return;
        if (!canEdit) { status("Read-only workspace"); return; }
        status("Saving estimation…"); clearTimeout(timer);
        timer = setTimeout(() => { void flush(); }, 300);
        deadline ??= setTimeout(() => { void flush(); }, 1200);
      },
      flush,
      retry() { if (!loaded) { void load(); return; } blocked = false; void flush(); void refresh(); },
      async reload() { await load(true); },
      async confirm() {
        if (!await flush()) return null;
        await refresh();
        if (blocked || !await flush()) return null;
        return { revision, document: latest };
      },
    };
    controller.current = handle;
    const stop = watchEstimationWorkspace(projectId, () => { void refresh(); });
    void load();
    return () => { live = false; stop(); clearTimeout(timer); clearTimeout(deadline); void flush(); if (controller.current === handle) controller.current = null; };
  }, [accountId, projectId, scope, canEdit]);

  return { doc, setDoc, ready, storage: ready ? storage : "Loading saved estimation…", storageError: ready ? storageError : "",
    flushStorage: async () => { await controller.current?.flush(); },
    confirmStorage: () => controller.current?.confirm() ?? Promise.resolve(null),
    retryStorage: () => controller.current?.retry(), reloadStorage: () => controller.current?.reload() ?? Promise.resolve(),
  };
}
