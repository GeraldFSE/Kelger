"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cloudRpc, loadCloudProject, loadCloudRevision, watchCloud, type CloudProject } from "@/lib/cloud-projects";
import { cloudOperation } from "@/lib/cloud-operation";
import { saveCloudOperation } from "@/lib/cloud-sync";
import { createCloudSaveBuffer } from "@/lib/cloud-save-buffer";
import { applyRemoteEdgeDeletion, applyRemoteNodeDeletion, canApplyRemoteEdge } from "@/lib/collaboration-operations";
import { changedFields, changedNodePositions } from "@/lib/model-editing";
import { isOwnPresence } from "@/lib/presence-identity";
import { modelImportContent } from "@/lib/session-file";

import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { clampCanvasPoint } from "@/lib/canvas";
import { getInsForgeClient } from "@/lib/insforge";
import { acquireRealtimeChannel } from "@/lib/realtime-channel";
import { getNodeLayout } from "@/lib/node-layout";
import { MODEL_SCHEMA_VERSION, operationTypeForKind, type ModelOperationKind, type ModelOperationType } from "@/lib/model-persistence";
import { getPresenceTextColor, presenceAvatars, presenceColors, type PresenceAvatarId } from "@/lib/presence";
import { updateLocalSessionSnapshot, readLocalSessionTitle } from "@/lib/session-registry";

export { getPresenceTextColor, presenceAvatars, presenceColors } from "@/lib/presence";
export type { PresenceAvatarId } from "@/lib/presence";

export type CollaborationStatus = "connecting" | "local" | "connected" | "offline";
export type SessionPrivacy = "private" | "shared";

export type Collaborator = {
  id: string;
  label: string;
  email?: string;
  color: string;
  avatar?: PresenceAvatarId;
  isSelf?: boolean;
};

/** Payload-free summary of an accepted operation, for guide context and traces. */
export type RecentChange = {
  operationType: ModelOperationType;
  kind: ModelOperationKind;
  revision: number;
  occurredAt: string;
  nodeIds: string[];
  linkIds: string[];
  bySelf: boolean;
};

export type RemoteCursor = {
  x: number;
  y: number;
  label: string;
  color: string;
  updatedAt: number;
};

type SessionSnapshot = {
  sessionId: string;
  title: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  revision: number;
  updatedAt: string;
};

type HistorySnapshot = Pick<SessionSnapshot, "title" | "nodes" | "edges">;

type NodePatch = Partial<Pick<GraphNode, "label" | "detail" | "units" | "value" | "initialValue" | "equation" | "shadowOf" | "loopDirection" | "loopSize">>;
type EdgePatch = Partial<Pick<GraphEdge, "kind" | "polarity" | "label" | "units" | "equation" | "connectionStyle" | "curve">>;

type SessionOperation = {
  id: string;
  sessionId: string;
  kind: ModelOperationKind;
  operationType: ModelOperationType;
  schemaVersion: typeof MODEL_SCHEMA_VERSION;
  baseRevision: number;
  node?: GraphNode;
  nodeId?: string;
  nodeIds?: string[];
  nodePositions?: Array<{ nodeId: string; position: { x: number; y: number } }>;
  position?: { x: number; y: number };
  nodePatch?: NodePatch;
  edge?: GraphEdge;
  edgeId?: string;
  edgeIds?: string[];
  edgePatch?: EdgePatch;
  title?: string;
  snapshot?: Pick<SessionSnapshot, "title" | "nodes" | "edges">;
  revision: number;
  senderId: string;
  timestamp: string;
};

type CollaborationEnvelope =
  | { type: "state_request"; senderId: string }
  | { type: "snapshot"; senderId: string; snapshot: SessionSnapshot }
  | { type: "operation"; senderId: string; operation: SessionOperation }
  | { type: "presence_request"; senderId: string }
  | { type: "presence_join"; senderId: string; member: Collaborator }
  | { type: "presence_profile"; senderId: string; member: Collaborator }
  | { type: "presence_leave"; senderId: string; memberId: string }
  | { type: "cursor_move"; senderId: string; cursor: { x: number; y: number } | null };

function createId(prefix: string) {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2)}-${Date.now()}`;
}

function getSelfId(sessionId: string) {
  const storageKey = `utc2704:client:${sessionId}`;
  const existing = window.sessionStorage.getItem(storageKey);
  if (existing) return existing;
  const next = createId("member");
  window.sessionStorage.setItem(storageKey, next);
  return next;
}

function getSelfLabel() {
  const stored = window.sessionStorage.getItem("utc2704:display-name")?.trim();
  return stored || "Guest";
}

function getSelfEmail() {
  const stored = window.sessionStorage.getItem("utc2704:display-email")?.trim();
  return stored || undefined;
}

function colorForId(id: string) {
  const colorIndex = [...id].reduce((total, character) => total + character.charCodeAt(0), 0) % presenceColors.length;
  return presenceColors[colorIndex];
}

function getSelfColor(clientId: string) {
  const stored = window.sessionStorage.getItem("utc2704:presence-color")?.trim();
  return stored && /^#[0-9a-f]{6}$/i.test(stored) ? stored : colorForId(clientId);
}

function getSelfAvatar() {
  const stored = window.sessionStorage.getItem("utc2704:presence-avatar")?.trim() as PresenceAvatarId | undefined;
  return stored && presenceAvatars.some((avatar) => avatar.id === stored) ? stored : "person";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isGraphNode(value: unknown): value is GraphNode {
  if (!isRecord(value)) return false;
  return typeof value.id === "string" && value.id.trim().length > 0
    && typeof value.label === "string" && value.label.trim().length > 0
    && ["variable", "stock", "flow", "cloud", "loop", "shadow"].includes(value.kind as string)
    && (value.kind === "shadow" ? typeof value.shadowOf === "string" && value.shadowOf.trim().length > 0 : value.shadowOf === undefined)
    && (value.loopDirection === undefined || value.loopDirection === "clockwise" || value.loopDirection === "counterclockwise")
    && (value.loopSize === undefined || (typeof value.loopSize === "number" && Number.isFinite(value.loopSize)))
    && typeof value.x === "number" && Number.isFinite(value.x)
    && typeof value.y === "number" && Number.isFinite(value.y)
    && (value.detail === undefined || typeof value.detail === "string")
    && (value.units === undefined || typeof value.units === "string")
    && (value.value === undefined || typeof value.value === "string" || typeof value.value === "number")
    && (value.initialValue === undefined || (typeof value.initialValue === "number" && Number.isFinite(value.initialValue)))
    && (value.equation === undefined || typeof value.equation === "string");
}

function isGraphEdge(value: unknown): value is GraphEdge {
  if (!isRecord(value)) return false;
  return typeof value.id === "string" && value.id.trim().length > 0
    && typeof value.from === "string" && value.from.trim().length > 0
    && typeof value.to === "string" && value.to.trim().length > 0
    && value.from !== value.to
    && (value.kind === undefined || value.kind === "causal" || value.kind === "flow")
    && (value.polarity === undefined || value.polarity === "+" || value.polarity === "-")
    && (value.label === undefined || typeof value.label === "string")
    && (value.units === undefined || typeof value.units === "string")
    && (value.equation === undefined || typeof value.equation === "string")
    && (value.connectionStyle === undefined || value.connectionStyle === "smoothstep" || value.connectionStyle === "bezier" || value.connectionStyle === "straight");
}

function normalizeNode(node: GraphNode): GraphNode {
  const { width, height } = getNodeLayout(node);
  return {
    ...node,
    detail: typeof node.detail === "string" ? node.detail : "",
    ...(typeof node.units === "string" && node.units.trim() ? { units: node.units.trim().slice(0, 40) } : {}),
    ...(node.value !== undefined ? { value: String(node.value) } : {}),
    ...clampCanvasPoint({ x: node.x, y: node.y }, { width, height }),
  };
}

function normalizeSnapshot(input: unknown, fallback: SessionSnapshot): SessionSnapshot | null {
  if (!isRecord(input) || !Array.isArray(input.nodes) || !Array.isArray(input.edges)) return null;
  if (input.nodes.length > 500 || input.edges.length > 1000) return null;

  const nodes: GraphNode[] = [];
  const nodeIds = new Set<string>();
  for (const value of input.nodes) {
    if (!isGraphNode(value) || nodeIds.has(value.id)) continue;
    const node = normalizeNode(value);
    nodeIds.add(node.id);
    nodes.push(node);
  }

  const edges: GraphEdge[] = [];
  const edgeIds = new Set<string>();
  const edgePairs = new Set<string>();
  // A causal arrow may end on a flow edge (its target is the flow's id), so flows are indexed first.
  const flowIds = new Set(input.edges.filter((value) => isGraphEdge(value) && value.kind === "flow" && nodeIds.has(value.from) && nodeIds.has(value.to)).map((value) => (value as GraphEdge).id));
  for (const value of input.edges) {
    if (!isGraphEdge(value) || edgeIds.has(value.id) || !nodeIds.has(value.from) || !(nodeIds.has(value.to) || (value.kind !== "flow" && flowIds.has(value.to)))) continue;
    const pair = `${value.from}→${value.to}`;
    if (edgePairs.has(pair)) continue;
    edgeIds.add(value.id);
    edgePairs.add(pair);
    edges.push(value);
  }

  const revision = typeof input.revision === "number" && Number.isFinite(input.revision) ? Math.max(0, Math.floor(input.revision)) : fallback.revision;
  const updatedAt = typeof input.updatedAt === "string" && !Number.isNaN(Date.parse(input.updatedAt)) ? input.updatedAt : fallback.updatedAt;
  const title = typeof input.title === "string" && input.title.trim() ? input.title.trim() : fallback.title;
  return { sessionId: fallback.sessionId, title, nodes, edges, revision, updatedAt };
}

function readSnapshot(storageKey: string, fallback: SessionSnapshot) {
  try {
    const raw = window.localStorage.getItem(storageKey);
    // A freshly created project has no snapshot yet; the name chosen in Create project lives in the local index until the first save.
    if (!raw) return { ...fallback, title: readLocalSessionTitle(fallback.sessionId) ?? fallback.title };
    return normalizeSnapshot(JSON.parse(raw) as unknown, fallback) ?? fallback;
  } catch {
    return fallback;
  }
}

function saveSnapshot(storageKey: string, snapshot: SessionSnapshot) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(snapshot));
  } catch {
    // Local persistence is a convenience fallback; collaboration still works over the active transport.
  }
}

function createOperation<T extends Omit<SessionOperation, "operationType" | "schemaVersion" | "baseRevision">>(operation: T, baseRevision: number): SessionOperation {
  return {
    ...operation,
    operationType: operationTypeForKind(operation.kind),
    schemaVersion: MODEL_SCHEMA_VERSION,
    baseRevision,
  };
}

const SAVE_DEBOUNCE_MS = 5000;
const MAX_RECENT_CHANGES = 10;

function summarizeOperation(operation: SessionOperation, bySelf: boolean): RecentChange {
  const nodeIds = new Set<string>();
  const linkIds = new Set<string>();
  if (operation.node) nodeIds.add(operation.node.id);
  if (operation.nodeId) nodeIds.add(operation.nodeId);
  for (const id of operation.nodeIds ?? []) nodeIds.add(id);
  for (const move of operation.nodePositions ?? []) nodeIds.add(move.nodeId);
  if (operation.edge) linkIds.add(operation.edge.id);
  if (operation.edgeId) linkIds.add(operation.edgeId);
  for (const id of operation.edgeIds ?? []) linkIds.add(id);
  return {
    operationType: operation.operationType,
    kind: operation.kind,
    revision: operation.revision,
    occurredAt: operation.timestamp,
    nodeIds: [...nodeIds].slice(0, 12),
    linkIds: [...linkIds].slice(0, 12),
    bySelf,
  };
}
const SAVE_FEEDBACK_MS = 220;
const MAX_HISTORY_ENTRIES = 100;

export function getDefaultSessionTitle(sessionId: string) {
  const projectId = sessionId.replace(/^(?:session-)+/i, "");
  if (projectId !== sessionId || /^[a-z0-9]{8}$/i.test(projectId)) {
    return `Project ${(projectId || sessionId).toUpperCase()}`;
  }
  return sessionId.replace(/[-_]+/g, " ") || "Untitled project";
}

function memberFromPresence(member: { presenceId?: string; type?: string }): Collaborator {
  const id = member.presenceId ?? createId("anonymous");
  return {
    id,
    label: member.type === "anonymous" ? `Guest ${id.slice(-4)}` : `Member ${id.slice(-4)}`,
    color: colorForId(id),
  };
}

export function useCollaborativeSession(sessionId: string, initialNodes: GraphNode[], initialEdges: GraphEdge[], privacy: SessionPrivacy = "private", cloudProject?: CloudProject, accountId?: string) {
  const storageKey = `utc2704:session:${encodeURIComponent(sessionId)}`;
  const fallbackSnapshot = useMemo<SessionSnapshot>(() => ({
    sessionId,
    title: getDefaultSessionTitle(sessionId),
    nodes: initialNodes,
    edges: initialEdges,
    revision: 0,
    updatedAt: new Date(0).toISOString(),
  }), [initialEdges, initialNodes, sessionId]);
  const clientIdRef = useRef("");
  const selfRef = useRef<Collaborator | null>(null);
  const revisionRef = useRef(fallbackSnapshot.revision);
  const snapshotRef = useRef<SessionSnapshot | null>(fallbackSnapshot);
  const transportRef = useRef<{ publish: (envelope: CollaborationEnvelope) => Promise<void>; close: () => void } | null>(null);
  const cursorPublishTimerRef = useRef<number | null>(null);
  const saveStatusTimerRef = useRef<number | null>(null);
  const saveFeedbackTimerRef = useRef<number | null>(null);
  const pendingSnapshotRef = useRef<SessionSnapshot | null>(null);
  const pendingCursorRef = useRef<{ x: number; y: number } | null>(null);
  const seenOperationsRef = useRef(new Set<string>());
  const undoStackRef = useRef<HistorySnapshot[]>([]);
  const redoStackRef = useRef<HistorySnapshot[]>([]);
  const [nodes, setNodes] = useState(initialNodes);
  const [edges, setEdges] = useState(initialEdges);
  const [members, setMembers] = useState<Collaborator[]>([]);
  const [cursors, setCursors] = useState<Record<string, RemoteCursor>>({});
  const [status, setStatus] = useState<CollaborationStatus>("connecting");
  const [saveState, setSaveState] = useState<"saving" | "saved">("saved");
  const [revision, setRevision] = useState(fallbackSnapshot.revision);
  const [title, setTitle] = useState(fallbackSnapshot.title);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
  const [recentChanges, setRecentChanges] = useState<RecentChange[]>([]);
  const [cloudError, setCloudError] = useState("");
  const [cloudSaving, setCloudSaving] = useState(false);
  const cloudFailed = useRef(false);
  const acknowledgedRevision = useRef(cloudProject?.revision ?? 0);
  const needsCloudReconcile = useRef(false);
  const refreshCloudRef = useRef<(() => void) | null>(null);
  const remoteConflict = useRef(false);
  // The factory only stores callbacks; it never invokes them during render.
  // eslint-disable-next-line react-hooks/refs
  const saveBuffer = useMemo(() => createCloudSaveBuffer<SessionOperation>({
    onPending: (pending) => {
      setCloudSaving(pending);
      if (!pending && needsCloudReconcile.current && !cloudFailed.current) refreshCloudRef.current?.();
    },
    onError: (error) => {
      cloudFailed.current = true;
      setCloudError(`${error instanceof Error ? error.message : "Cloud save failed"}. Your draft remains on this device. Export it before reloading the server version.`);
    },
    send: async (operation) => {
      if (cloudFailed.current) return;
      if (snapshotRef.current) saveSnapshot(storageKey, snapshotRef.current);
      // Buffering reduces server revisions. Use the last acknowledged revision,
      // not the optimistic UI counter. Never overwrite a remote conflict with a snapshot.
      if (operation.kind === "import_snapshot" && remoteConflict.current) throw new Error("REVISION_CONFLICT: reload before replacing the model");
      const rebased = { ...operation, baseRevision: acknowledgedRevision.current, revision: acknowledgedRevision.current + 1 };
      const saved = await saveCloudOperation(rebased, acknowledgedRevision.current,
        next => cloudRpc<number>("studio_apply_operation", { project_id: sessionId, operation: cloudOperation(next) }),
        () => loadCloudRevision(sessionId));
      acknowledgedRevision.current = saved.revision;
      if (saved.reconcile) remoteConflict.current = true;
      if (saved.reconcile || saved.revision !== operation.revision) needsCloudReconcile.current = true;
    },
  }), [sessionId, storageKey]);

  const noteOperation = useCallback((operation: SessionOperation, bySelf: boolean) => {
    setRecentChanges((current) => [...current, summarizeOperation(operation, bySelf)].slice(-MAX_RECENT_CHANGES));
  }, [setRecentChanges]);

  const publishOperation = useCallback((operation: SessionOperation) => {
    if (cloudProject) {
      if (!cloudProject.canEdit || cloudFailed.current) return;
      noteOperation(operation, true);
      saveBuffer.enqueue(operation);
      return;
    }
    noteOperation(operation, true);
    void transportRef.current?.publish({ type: "operation", senderId: clientIdRef.current, operation });
  }, [cloudProject, noteOperation, saveBuffer]);

  const flushCloud = useCallback(async () => {
    await saveBuffer.flush();
    if (cloudFailed.current) return null;
    // Explicit run/navigation boundaries need the server-authoritative revision.
    // A fresh authorised load also includes any edits accepted from another device.
    if (cloudProject) {
      try { return await loadCloudProject(sessionId); }
      catch { setCloudError("Could not confirm the cloud save. Your local draft is retained."); return null; }
    }
    return snapshotRef.current;
  }, [cloudProject, saveBuffer, sessionId]);

  useEffect(() => {
    if (!cloudProject) return;
    const preserveDraft = () => {
      const snapshot = pendingSnapshotRef.current;
      if (snapshot) saveSnapshot(storageKey, snapshot);
    };
    const hidden = () => {
      if (document.visibilityState !== "hidden") return;
      preserveDraft();
      void saveBuffer.flush();
    };
    const leaving = (event: BeforeUnloadEvent) => {
      preserveDraft();
      if (saveBuffer.pending()) { void saveBuffer.flush(); event.preventDefault(); event.returnValue = ""; }
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("beforeunload", leaving);
    return () => {
      preserveDraft();
      void saveBuffer.flush();
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("beforeunload", leaving);
    };
  }, [cloudProject, saveBuffer, storageKey]);

  const snapshotForHistory = useCallback((snapshot: SessionSnapshot): HistorySnapshot => ({
    title: snapshot.title,
    nodes: [...snapshot.nodes],
    edges: [...snapshot.edges],
  }), []);

  const recordLocalHistory = useCallback(() => {
    const current = snapshotRef.current;
    if (!current) return;
    undoStackRef.current = [...undoStackRef.current, snapshotForHistory(current)].slice(-MAX_HISTORY_ENTRIES);
    redoStackRef.current = [];
    setHistoryState({ canUndo: true, canRedo: false });
  }, [snapshotForHistory]);

  const commitSnapshot = useCallback((nextNodes: GraphNode[], nextEdges: GraphEdge[], revision: number, updatedAt = new Date().toISOString(), nextTitle = snapshotRef.current?.title ?? getDefaultSessionTitle(sessionId), options: { scheduleSave?: boolean } = {}) => {
    if (cloudProject && options.scheduleSave !== false && (!cloudProject.canEdit || cloudFailed.current)) return;
    const snapshot = { sessionId, title: nextTitle, nodes: nextNodes, edges: nextEdges, revision, updatedAt };
    snapshotRef.current = snapshot;
    revisionRef.current = revision;
    setRevision(revision);
    setTitle(nextTitle);
    setNodes(nextNodes);
    setEdges(nextEdges);
    updateLocalSessionSnapshot({ sessionId, title: nextTitle, revision, updatedAt, nodeCount: nextNodes.length, edgeCount: nextEdges.length }, privacy);
    if (saveStatusTimerRef.current !== null) window.clearTimeout(saveStatusTimerRef.current);
    if (saveFeedbackTimerRef.current !== null) window.clearTimeout(saveFeedbackTimerRef.current);
    saveStatusTimerRef.current = null;
    saveFeedbackTimerRef.current = null;
    pendingSnapshotRef.current = options.scheduleSave === false ? null : snapshot;
    if (options.scheduleSave !== false) {
      saveStatusTimerRef.current = window.setTimeout(() => {
        saveStatusTimerRef.current = null;
        const pendingSnapshot = pendingSnapshotRef.current;
        if (!pendingSnapshot) return;
        setSaveState("saving");
        saveSnapshot(storageKey, pendingSnapshot);
        pendingSnapshotRef.current = null;
        saveFeedbackTimerRef.current = window.setTimeout(() => {
          saveFeedbackTimerRef.current = null;
          setSaveState("saved");
        }, SAVE_FEEDBACK_MS);
      }, SAVE_DEBOUNCE_MS);
    } else {
      setSaveState("saved");
    }
    setLastSyncedAt(new Date(updatedAt));
  }, [cloudProject, privacy, storageKey, sessionId]);

  const addNode = useCallback((node: GraphNode) => {
    const { nodes, edges } = snapshotRef.current ?? fallbackSnapshot;
    if (nodes.some((current) => current.id === node.id)) return;
    recordLocalHistory();
    const operation = createOperation({
      id: createId("op"),
      sessionId,
      kind: "add_node",
      node,
      revision: revisionRef.current + 1,
      senderId: clientIdRef.current,
      timestamp: new Date().toISOString(),
    }, revisionRef.current);
    seenOperationsRef.current.add(operation.id);
    const nextNodes = [...nodes, node];
    commitSnapshot(nextNodes, edges, operation.revision, operation.timestamp);
    publishOperation(operation);
  }, [commitSnapshot, fallbackSnapshot, publishOperation, recordLocalHistory, sessionId]);

  const addEdge = useCallback((edge: GraphEdge) => {
    const { nodes, edges } = snapshotRef.current ?? fallbackSnapshot;
    if (edges.some((current) => current.id === edge.id || (current.from === edge.from && current.to === edge.to))) return;
    recordLocalHistory();
    const operation = createOperation({
      id: createId("op"),
      sessionId,
      kind: "add_edge",
      edge,
      revision: revisionRef.current + 1,
      senderId: clientIdRef.current,
      timestamp: new Date().toISOString(),
    }, revisionRef.current);
    seenOperationsRef.current.add(operation.id);
    const nextEdges = [...edges, edge];
    commitSnapshot(nodes, nextEdges, operation.revision, operation.timestamp);
    publishOperation(operation);
  }, [commitSnapshot, fallbackSnapshot, publishOperation, recordLocalHistory, sessionId]);

  const moveNodes = useCallback((moves: Array<{ nodeId: string; position: { x: number; y: number } }>) => {
    const { nodes, edges } = snapshotRef.current ?? fallbackSnapshot;
    const changed = changedNodePositions(nodes, moves);
    if (!changed.length) return;
    recordLocalHistory();
    const operation = createOperation({
      id: createId("op"),
      sessionId,
      kind: "move_nodes",
      nodePositions: changed,
      revision: revisionRef.current + 1,
      senderId: clientIdRef.current,
      timestamp: new Date().toISOString(),
    }, revisionRef.current);
    seenOperationsRef.current.add(operation.id);
    const changedPositions = new Map(changed.map(({ nodeId, position }) => [nodeId, position]));
    const nextNodes = nodes.map((node) => {
      const position = changedPositions.get(node.id);
      return position ? { ...node, ...position } : node;
    });
    commitSnapshot(nextNodes, edges, operation.revision, operation.timestamp);
    publishOperation(operation);
  }, [commitSnapshot, fallbackSnapshot, publishOperation, recordLocalHistory, sessionId]);

  const moveNode = useCallback((nodeId: string, position: { x: number; y: number }) => {
    moveNodes([{ nodeId, position }]);
  }, [moveNodes]);

  const importSnapshot = useCallback((imported: Pick<SessionSnapshot, "title" | "nodes" | "edges">) => {
    const timestamp = new Date().toISOString();
    const snapshot = normalizeSnapshot({
      sessionId,
      ...modelImportContent((snapshotRef.current ?? fallbackSnapshot).title, imported),
    }, snapshotRef.current ?? fallbackSnapshot);
    if (!snapshot) return;
    recordLocalHistory();
    snapshot.revision = revisionRef.current + 1;
    snapshot.updatedAt = timestamp;
    const operation = createOperation({
      id: createId("op"),
      sessionId,
      kind: "import_snapshot",
      snapshot,
      revision: revisionRef.current + 1,
      senderId: clientIdRef.current,
      timestamp,
    }, revisionRef.current);
    seenOperationsRef.current.add(operation.id);
    commitSnapshot(snapshot.nodes, snapshot.edges, operation.revision, timestamp, snapshot.title);
    publishOperation(operation);
  }, [commitSnapshot, fallbackSnapshot, publishOperation, recordLocalHistory, sessionId]);

  const applyHistorySnapshot = useCallback((target: HistorySnapshot) => {
    const current = snapshotRef.current;
    if (!current) return;
    const timestamp = new Date().toISOString();
    const snapshot = normalizeSnapshot({ ...target, sessionId }, current);
    if (!snapshot) return;
    snapshot.revision = revisionRef.current + 1;
    snapshot.updatedAt = timestamp;
    const operation = createOperation({
      id: createId("op"),
      sessionId,
      kind: "import_snapshot",
      snapshot,
      revision: snapshot.revision,
      senderId: clientIdRef.current,
      timestamp,
    }, revisionRef.current);
    seenOperationsRef.current.add(operation.id);
    commitSnapshot(snapshot.nodes, snapshot.edges, snapshot.revision, timestamp, snapshot.title);
    publishOperation(operation);
  }, [commitSnapshot, publishOperation, sessionId]);

  const undo = useCallback(() => {
    const target = undoStackRef.current.pop();
    const current = snapshotRef.current;
    if (!target || !current) return false;
    redoStackRef.current = [...redoStackRef.current, snapshotForHistory(current)].slice(-MAX_HISTORY_ENTRIES);
    setHistoryState({ canUndo: undoStackRef.current.length > 0, canRedo: true });
    applyHistorySnapshot(target);
    return true;
  }, [applyHistorySnapshot, snapshotForHistory]);

  const redo = useCallback(() => {
    const target = redoStackRef.current.pop();
    const current = snapshotRef.current;
    if (!target || !current) return false;
    undoStackRef.current = [...undoStackRef.current, snapshotForHistory(current)].slice(-MAX_HISTORY_ENTRIES);
    setHistoryState({ canUndo: true, canRedo: redoStackRef.current.length > 0 });
    applyHistorySnapshot(target);
    return true;
  }, [applyHistorySnapshot, snapshotForHistory]);

  useEffect(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    queueMicrotask(() => setHistoryState({ canUndo: false, canRedo: false }));
  }, [sessionId]);

  const formatNodes = useCallback((positions: Array<{ nodeId: string; position: { x: number; y: number } }>) => {
    const { nodes, edges } = snapshotRef.current ?? fallbackSnapshot;
    if (!positions.length) return;
    const nextPositions = changedNodePositions(nodes, positions);
    if (!nextPositions.length) return;
    recordLocalHistory();
    const operation = createOperation({
      id: createId("op"),
      sessionId,
      kind: "format_nodes",
      nodePositions: nextPositions,
      revision: revisionRef.current + 1,
      senderId: clientIdRef.current,
      timestamp: new Date().toISOString(),
    }, revisionRef.current);
    seenOperationsRef.current.add(operation.id);
    const positionMap = new Map(nextPositions.map(({ nodeId, position }) => [nodeId, position]));
      const nextNodes = nodes.map((node) => {
        const position = positionMap.get(node.id);
        return position ? { ...node, ...position } : node;
      });
    commitSnapshot(nextNodes, edges, operation.revision, operation.timestamp);
    publishOperation(operation);
  }, [commitSnapshot, fallbackSnapshot, publishOperation, recordLocalHistory, sessionId]);

  const updateNode = useCallback((nodeId: string, nodePatch: NodePatch) => {
    const { nodes, edges } = snapshotRef.current ?? fallbackSnapshot;
    const currentNode = nodes.find((node) => node.id === nodeId);
    if (!currentNode) return;
    nodePatch = changedFields(currentNode, nodePatch);
    if (!Object.keys(nodePatch).length) return;
    recordLocalHistory();
    const nextNode = { ...currentNode, ...nodePatch };
    const operation = createOperation({
      id: createId("op"),
      sessionId,
      kind: "update_node",
      nodeId,
      nodePatch,
      revision: revisionRef.current + 1,
      senderId: clientIdRef.current,
      timestamp: new Date().toISOString(),
    }, revisionRef.current);
    seenOperationsRef.current.add(operation.id);
    const nextNodes = nodes.map((node) => node.id === nodeId ? nextNode : node);
    commitSnapshot(nextNodes, edges, operation.revision, operation.timestamp);
    publishOperation(operation);
  }, [commitSnapshot, fallbackSnapshot, publishOperation, recordLocalHistory, sessionId]);

  const updateEdge = useCallback((edgeId: string, edgePatch: EdgePatch) => {
    const { nodes, edges } = snapshotRef.current ?? fallbackSnapshot;
    const currentEdge = edges.find((edge) => edge.id === edgeId);
    if (!currentEdge) return;
    edgePatch = changedFields(currentEdge, edgePatch);
    if (!Object.keys(edgePatch).length) return;
    recordLocalHistory();
    const nextEdge = { ...currentEdge, ...edgePatch };
    const operation = createOperation({
      id: createId("op"),
      sessionId,
      kind: "update_edge",
      edgeId,
      edgePatch,
      revision: revisionRef.current + 1,
      senderId: clientIdRef.current,
      timestamp: new Date().toISOString(),
    }, revisionRef.current);
    seenOperationsRef.current.add(operation.id);
    const nextEdges = edges.map((edge) => edge.id === edgeId ? nextEdge : edge);
    commitSnapshot(nodes, nextEdges, operation.revision, operation.timestamp);
    publishOperation(operation);
  }, [commitSnapshot, fallbackSnapshot, publishOperation, recordLocalHistory, sessionId]);

  const updateTitle = useCallback((nextTitle: string) => {
    const { nodes, edges } = snapshotRef.current ?? fallbackSnapshot;
    const normalizedTitle = nextTitle.trim();
    const currentTitle = snapshotRef.current?.title ?? getDefaultSessionTitle(sessionId);
    if (!normalizedTitle || normalizedTitle === currentTitle) return;
    recordLocalHistory();
    const operation = createOperation({
      id: createId("op"),
      sessionId,
      kind: "update_title",
      title: normalizedTitle,
      revision: revisionRef.current + 1,
      senderId: clientIdRef.current,
      timestamp: new Date().toISOString(),
    }, revisionRef.current);
    seenOperationsRef.current.add(operation.id);
    commitSnapshot(nodes, edges, operation.revision, operation.timestamp, normalizedTitle);
    publishOperation(operation);
  }, [commitSnapshot, fallbackSnapshot, publishOperation, recordLocalHistory, sessionId]);

  const deleteNodes = useCallback((nodeIds: string[]) => {
    const { nodes, edges } = snapshotRef.current ?? fallbackSnapshot;
    const ids = new Set(nodeIds);
    if (!ids.size) return;
    const { nodes: nextNodes, edges: nextEdges } = applyRemoteNodeDeletion(nodes, edges, [...ids]);
    if (nextNodes.length === nodes.length) return;
    recordLocalHistory();
    const operation = createOperation({
      id: createId("op"),
      sessionId,
      kind: "delete_nodes",
      nodeIds: [...ids],
      revision: revisionRef.current + 1,
      senderId: clientIdRef.current,
      timestamp: new Date().toISOString(),
    }, revisionRef.current);
    seenOperationsRef.current.add(operation.id);
    commitSnapshot(nextNodes, nextEdges, operation.revision, operation.timestamp);
    publishOperation(operation);
  }, [commitSnapshot, fallbackSnapshot, publishOperation, recordLocalHistory, sessionId]);

  const deleteEdges = useCallback((edgeIds: string[]) => {
    const { nodes, edges } = snapshotRef.current ?? fallbackSnapshot;
    const ids = new Set(edgeIds);
    if (!ids.size) return;
    // An arrow that ends on a deleted flow goes with it.
    const nextEdges = applyRemoteEdgeDeletion(edges, [...ids]);
    if (nextEdges.length === edges.length) return;
    recordLocalHistory();
    const operation = createOperation({
      id: createId("op"),
      sessionId,
      kind: "delete_edges",
      edgeIds: [...ids],
      revision: revisionRef.current + 1,
      senderId: clientIdRef.current,
      timestamp: new Date().toISOString(),
    }, revisionRef.current);
    seenOperationsRef.current.add(operation.id);
    commitSnapshot(nodes, nextEdges, operation.revision, operation.timestamp);
    publishOperation(operation);
  }, [commitSnapshot, fallbackSnapshot, publishOperation, recordLocalHistory, sessionId]);

  const updateCursor = useCallback((cursor: { x: number; y: number } | null) => {
    if (!clientIdRef.current) return;
    pendingCursorRef.current = cursor;
    if (cursor === null) {
      if (cursorPublishTimerRef.current !== null) window.clearTimeout(cursorPublishTimerRef.current);
      cursorPublishTimerRef.current = null;
      void transportRef.current?.publish({ type: "cursor_move", senderId: clientIdRef.current, cursor: null });
      return;
    }
    if (cursorPublishTimerRef.current !== null) return;
    cursorPublishTimerRef.current = window.setTimeout(() => {
      cursorPublishTimerRef.current = null;
      const pendingCursor = pendingCursorRef.current;
      if (pendingCursor) void transportRef.current?.publish({ type: "cursor_move", senderId: clientIdRef.current, cursor: pendingCursor });
    }, 50);
  }, []);

  const renameSelf = useCallback((label: string, color?: string, avatar?: PresenceAvatarId) => {
    const nextLabel = label.trim();
    const self = selfRef.current;
    if (!nextLabel || !self || !clientIdRef.current) return;
    const nextColor = color && /^#[0-9a-f]{6}$/i.test(color) ? color : self.color;
    const nextAvatar = avatar && presenceAvatars.some((choice) => choice.id === avatar) ? avatar : self.avatar ?? "person";
    window.sessionStorage.setItem("utc2704:display-name", nextLabel);
    window.sessionStorage.setItem("utc2704:presence-color", nextColor);
    window.sessionStorage.setItem("utc2704:presence-avatar", nextAvatar);
    const nextSelf = { ...self, label: nextLabel, color: nextColor, avatar: nextAvatar };
    selfRef.current = nextSelf;
    setMembers((current) => current.map((member) => member.id === nextSelf.id ? nextSelf : member));
    void transportRef.current?.publish({ type: "presence_join", senderId: clientIdRef.current, member: nextSelf });
    void transportRef.current?.publish({ type: "presence_profile", senderId: clientIdRef.current, member: nextSelf });
  }, [setMembers]);

  useEffect(() => {
    let isActive = true;
    const clientId = getSelfId(sessionId);
    clientIdRef.current = clientId;
    const self: Collaborator = { id: clientId, label: getSelfLabel(), email: getSelfEmail(), color: getSelfColor(clientId), avatar: getSelfAvatar(), isSelf: true };
    selfRef.current = self;
    queueMicrotask(() => {
      setMembers([self]);
      setCursors({});
    });
    const stored = cloudProject ?? readSnapshot(storageKey, fallbackSnapshot);
    snapshotRef.current = stored;
    revisionRef.current = stored.revision;
    queueMicrotask(() => {
      if (!isActive) return;
      commitSnapshot(stored.nodes, stored.edges, stored.revision, stored.updatedAt, stored.title, { scheduleSave: false });
    });
    queueMicrotask(() => setMembers((current) => current.some((member) => member.id === self.id) ? current : [self, ...current]));

    const applySnapshot = (incoming: SessionSnapshot) => {
      if (!isRecord(incoming) || incoming.sessionId !== sessionId) return;
      const normalized = normalizeSnapshot(incoming, fallbackSnapshot);
      if (!normalized) return;
      const current = snapshotRef.current;
      if (current && normalized.revision < current.revision) return;
      if (current && normalized.revision === current.revision && normalized.updatedAt <= current.updatedAt) return;
      commitSnapshot(normalized.nodes, normalized.edges, normalized.revision, normalized.updatedAt, normalized.title);
    };

    const applyOperation = (operation: SessionOperation) => {
      if (!isRecord(operation) || operation.sessionId !== sessionId || typeof operation.id !== "string" || !operation.id || !Number.isFinite(operation.revision) || typeof operation.timestamp !== "string" || seenOperationsRef.current.has(operation.id)) return;
      seenOperationsRef.current.add(operation.id);
      noteOperation(operation, false);
      revisionRef.current = Math.max(revisionRef.current, operation.revision);
      const current = snapshotRef.current;
      if (!current) return;
      const nextRevision = Math.max(current.revision, operation.revision);
      const nextUpdatedAt = operation.timestamp > current.updatedAt ? operation.timestamp : current.updatedAt;
      if (operation.kind === "add_node" && operation.node && isGraphNode(operation.node) && !current.nodes.some((node) => node.id === operation.node?.id)) {
        commitSnapshot([...current.nodes, normalizeNode(operation.node)], current.edges, nextRevision, nextUpdatedAt);
      }
      if (operation.kind === "move_node" && operation.nodeId && operation.position && current.nodes.some((node) => node.id === operation.nodeId)) {
        const nextNodes = current.nodes.map((node) => node.id === operation.nodeId
          ? { ...node, ...clampCanvasPoint(operation.position!, getNodeLayout(node)) }
          : node);
        commitSnapshot(nextNodes, current.edges, nextRevision, nextUpdatedAt);
      }
      if (operation.kind === "move_nodes" && operation.nodePositions?.length) {
        const positionMap = new Map(operation.nodePositions.flatMap(({ nodeId, position }) => {
          const node = current.nodes.find((item) => item.id === nodeId);
          return node && Number.isFinite(position.x) && Number.isFinite(position.y)
            ? [[nodeId, clampCanvasPoint(position, getNodeLayout(node))] as const]
            : [];
        }));
        const nextNodes = current.nodes.map((node) => {
          const position = positionMap.get(node.id);
          return position ? { ...node, ...position } : node;
        });
        if (nextNodes.some((node, index) => node.x !== current.nodes[index]?.x || node.y !== current.nodes[index]?.y)) {
          commitSnapshot(nextNodes, current.edges, nextRevision, nextUpdatedAt);
        }
      }
      if (operation.kind === "format_nodes" && operation.nodePositions?.length) {
        const positionMap = new Map(operation.nodePositions.flatMap(({ nodeId, position }) => {
          const node = current.nodes.find((item) => item.id === nodeId);
          return node && Number.isFinite(position.x) && Number.isFinite(position.y)
            ? [[nodeId, clampCanvasPoint(position, getNodeLayout(node))] as const]
            : [];
        }));
        const nextNodes = current.nodes.map((node) => {
          const position = positionMap.get(node.id);
          return position ? { ...node, ...position } : node;
        });
        if (nextNodes.some((node, index) => node.x !== current.nodes[index]?.x || node.y !== current.nodes[index]?.y)) {
          commitSnapshot(nextNodes, current.edges, nextRevision, nextUpdatedAt);
        }
      }
      if (operation.kind === "update_node" && operation.nodeId && operation.nodePatch && current.nodes.some((node) => node.id === operation.nodeId)) {
        const nextNodes = current.nodes.map((node) => node.id === operation.nodeId ? { ...node, ...operation.nodePatch } : node);
        commitSnapshot(nextNodes, current.edges, nextRevision, nextUpdatedAt);
      }
      if (operation.kind === "add_edge" && operation.edge && isGraphEdge(operation.edge)
        && canApplyRemoteEdge(operation.edge, current.nodes, current.edges)) {
        commitSnapshot(current.nodes, [...current.edges, operation.edge], nextRevision, nextUpdatedAt);
      }
      if (operation.kind === "update_edge" && operation.edgeId && operation.edgePatch && current.edges.some((edge) => edge.id === operation.edgeId)) {
        const nextEdges = current.edges.map((edge) => edge.id === operation.edgeId ? { ...edge, ...operation.edgePatch } : edge);
        commitSnapshot(current.nodes, nextEdges, nextRevision, nextUpdatedAt);
      }
      if (operation.kind === "update_title" && operation.title) {
        commitSnapshot(current.nodes, current.edges, nextRevision, nextUpdatedAt, operation.title);
      }
      if (operation.kind === "import_snapshot" && operation.snapshot) {
        const imported = normalizeSnapshot({ ...operation.snapshot, sessionId }, current);
        if (imported) commitSnapshot(imported.nodes, imported.edges, nextRevision, nextUpdatedAt, imported.title);
      }
      if (operation.kind === "delete_nodes" && operation.nodeIds?.length) {
        const { nodes: nextNodes, edges: nextEdges } = applyRemoteNodeDeletion(current.nodes, current.edges, operation.nodeIds);
        if (nextNodes.length !== current.nodes.length || nextEdges.length !== current.edges.length) {
          commitSnapshot(nextNodes, nextEdges, nextRevision, nextUpdatedAt);
        }
      }
      if (operation.kind === "delete_edges" && operation.edgeIds?.length) {
        const nextEdges = applyRemoteEdgeDeletion(current.edges, operation.edgeIds);
        if (nextEdges.length !== current.edges.length) commitSnapshot(current.nodes, nextEdges, nextRevision, nextUpdatedAt);
      }
    };

    const addMember = (member: Collaborator) => {
      if (isOwnPresence(member.id, clientId, accountId)) return;
      const normalizedMember = {
        ...member,
        isSelf: false,
        ...(member.label === "You" ? { label: `Guest ${member.id.slice(-4)}` } : {}),
      };
      memberDirectory.set(normalizedMember.id, normalizedMember);
      setMembers((current) => current.some((item) => item.id === normalizedMember.id)
        ? current.map((item) => item.id === normalizedMember.id ? normalizedMember : item)
        : [...current, normalizedMember]);
    };
    const removeMember = (memberId: string) => {
      memberDirectory.delete(memberId);
      setMembers((current) => current.filter((member) => member.id !== memberId));
      setCursors((current) => {
        if (!(memberId in current)) return current;
        const next = { ...current };
        delete next[memberId];
        return next;
      });
    };

    const memberDirectory = new Map<string, Collaborator>([[clientId, self]]);
    const applyCursor = (senderId: string, cursor: { x: number; y: number } | null) => {
      if (senderId === clientId) return;
      if (!cursor) {
        setCursors((current) => {
          if (!(senderId in current)) return current;
          const next = { ...current };
          delete next[senderId];
          return next;
        });
        return;
      }
      const member = memberDirectory.get(senderId) ?? {
        id: senderId,
        label: `Member ${senderId.slice(-4)}`,
        color: colorForId(senderId),
      };
      setCursors((current) => ({ ...current, [senderId]: { ...cursor, label: member.label, color: member.color, updatedAt: Date.now() } }));
    };

    let broadcastChannel: BroadcastChannel | null = null;
    let realtimeClient: ReturnType<typeof getInsForgeClient> = null;
    let realtimeLease: ReturnType<typeof acquireRealtimeChannel> | null = null;
    let hasSentPresenceLeave = false;
    const publish = async (envelope: CollaborationEnvelope) => {
      if (cloudProject && ["operation", "snapshot", "state_request"].includes(envelope.type)) return;
      broadcastChannel?.postMessage(envelope);
      const localPresenceEvent = envelope.type === "presence_request" || envelope.type === "presence_join" || envelope.type === "presence_leave";
      if (!localPresenceEvent && realtimeClient && realtimeClient.realtime.isConnected) {
        try {
          await realtimeClient.realtime.publish(`studio:${sessionId}`, envelope.type, envelope);
        } catch {
          // The local channel remains usable if an InsForge channel is not configured yet.
        }
      }
    };

    const localHandler = (event: MessageEvent<CollaborationEnvelope>) => {
      const message = event.data;
      if (cloudProject && ["operation", "snapshot", "state_request"].includes(message?.type)) return;
      if (!message || message.senderId === clientId) return;
      if (message.type === "state_request") {
        const current = snapshotRef.current;
        if (current) void publish({ type: "snapshot", senderId: clientId, snapshot: current });
      }
      if (message.type === "snapshot") applySnapshot(message.snapshot);
      if (message.type === "operation") applyOperation(message.operation);
      if (message.type === "presence_request") void publish({ type: "presence_join", senderId: clientId, member: selfRef.current ?? self });
      if (message.type === "presence_join") addMember(message.member);
      if (message.type === "presence_profile") addMember(message.member);
      if (message.type === "presence_leave") removeMember(message.memberId);
      if (message.type === "cursor_move") applyCursor(message.senderId, message.cursor);
    };

    const sendPresenceLeave = () => {
      if (hasSentPresenceLeave) return;
      hasSentPresenceLeave = true;
      const leaveEnvelope: CollaborationEnvelope = { type: "presence_leave", senderId: clientId, memberId: clientId };
      broadcastChannel?.postMessage(leaveEnvelope);
    };

    if (typeof BroadcastChannel !== "undefined") {
      broadcastChannel = new BroadcastChannel(`utc2704:${sessionId}`);
      broadcastChannel.addEventListener("message", localHandler);
    }

    const handlePageHide = (event: PageTransitionEvent) => {
      if (event.persisted) return;
      sendPresenceLeave();
    };
    const handleProfileChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ name?: unknown; color?: unknown; avatar?: unknown }>).detail;
      if (!detail || typeof detail.name !== "string" || typeof detail.color !== "string" || typeof detail.avatar !== "string") return;
      renameSelf(detail.name, detail.color, detail.avatar as PresenceAvatarId);
    };
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("beforeunload", sendPresenceLeave);
    window.addEventListener("utc2704:profile-changed", handleProfileChanged);

    transportRef.current = { publish, close: () => broadcastChannel?.close() };
    void publish({ type: "presence_request", senderId: clientId });
    void publish({ type: "presence_profile", senderId: clientId, member: self });
    void publish({ type: "state_request", senderId: clientId });
    const presenceInterval = window.setInterval(() => {
      void publish({ type: "presence_join", senderId: clientId, member: selfRef.current ?? self });
      void publish({ type: "presence_profile", senderId: clientId, member: selfRef.current ?? self });
    }, 1500);
    const cursorCleanupInterval = window.setInterval(() => {
      const cutoff = Date.now() - 15000;
      setCursors((current) => Object.fromEntries(Object.entries(current).filter(([, cursor]) => cursor.updatedAt > cutoff)));
    }, 5000);

    const realtimeHandlers: Array<() => void> = [];
    let retryInitialSubscription: (() => void) | null = null;

    async function connectInsForge() {
      if (privacy === "private" && !cloudProject) {
        setStatus("local");
        return;
      }
      realtimeClient = getInsForgeClient();
      if (!realtimeClient) {
        setStatus("local");
        return;
      }

      try {
        realtimeLease = acquireRealtimeChannel(realtimeClient.realtime, `studio:${sessionId}`);
        const response = await realtimeLease.subscribe();
        if (!isActive) return;
        if (!response.ok) throw new Error(response.error?.message ?? "Unable to subscribe");
        setStatus("connected");
        response.presence.members.forEach((member) => addMember(memberFromPresence(member)));

        const handleOperation = (message: { meta?: { channel?: string }; operation?: SessionOperation }) => {
          if (cloudProject) return;
          if (message.meta?.channel && message.meta.channel !== `studio:${sessionId}`) return;
          if (message.operation) applyOperation(message.operation);
        };
        const handleSnapshot = (message: { meta?: { channel?: string }; snapshot?: SessionSnapshot }) => {
          if (cloudProject) return;
          if (message.meta?.channel && message.meta.channel !== `studio:${sessionId}`) return;
          if (message.snapshot) applySnapshot(message.snapshot);
        };
        const handlePresenceJoin = (message: { meta?: { channel?: string }; member?: { presenceId?: string; type?: string } }) => {
          if (message.meta?.channel && message.meta.channel !== `studio:${sessionId}`) return;
          if (message.member) addMember(memberFromPresence(message.member));
        };
        const handlePresenceProfile = (message: { meta?: { channel?: string }; member?: Collaborator }) => {
          if (message.meta?.channel && message.meta.channel !== `studio:${sessionId}`) return;
          if (message.member) addMember(message.member);
        };
        const handlePresenceLeave = (message: { meta?: { channel?: string }; member?: { presenceId?: string } }) => {
          if (message.meta?.channel && message.meta.channel !== `studio:${sessionId}`) return;
          if (message.member?.presenceId) removeMember(message.member.presenceId);
        };
        const handleStateRequest = (message: { meta?: { channel?: string }; senderId?: string }) => {
          if (message.meta?.channel && message.meta.channel !== `studio:${sessionId}`) return;
          if (message.senderId === clientId) return;
          const current = snapshotRef.current;
          if (current) void publish({ type: "snapshot", senderId: clientId, snapshot: current });
        };
        const handleCursorMove = (message: { meta?: { channel?: string }; senderId?: string; cursor?: { x: number; y: number } | null }) => {
          if (message.meta?.channel && message.meta.channel !== `studio:${sessionId}`) return;
          if (message.senderId && message.cursor !== undefined) applyCursor(message.senderId, message.cursor);
        };
        realtimeClient.realtime.on("operation", handleOperation);
        realtimeClient.realtime.on("snapshot", handleSnapshot);
        realtimeClient.realtime.on("presence:join", handlePresenceJoin);
        realtimeClient.realtime.on("presence_profile", handlePresenceProfile);
        realtimeClient.realtime.on("presence:leave", handlePresenceLeave);
        realtimeClient.realtime.on("state_request", handleStateRequest);
        realtimeClient.realtime.on("cursor_move", handleCursorMove);
        realtimeHandlers.push(
          () => realtimeClient?.realtime.off("operation", handleOperation),
          () => realtimeClient?.realtime.off("snapshot", handleSnapshot),
          () => realtimeClient?.realtime.off("presence:join", handlePresenceJoin),
          () => realtimeClient?.realtime.off("presence_profile", handlePresenceProfile),
          () => realtimeClient?.realtime.off("presence:leave", handlePresenceLeave),
          () => realtimeClient?.realtime.off("state_request", handleStateRequest),
          () => realtimeClient?.realtime.off("cursor_move", handleCursorMove),
        );
        const reconnect = async () => {
          if (!isActive || !realtimeClient) return;
          try {
            const result = await realtimeLease?.subscribe();
            if (!isActive) return;
            if (!result?.ok) { setStatus("offline"); return; }
            setStatus("connected");
            setMembers([selfRef.current ?? self]);
            setCursors({});
            result.presence.members.forEach(member => addMember(memberFromPresence(member)));
            void publish({ type: "presence_profile", senderId: clientId, member: selfRef.current ?? self });
            refreshCloudRef.current?.();
          } catch { if (isActive) setStatus("offline"); }
        };
        const disconnected = () => { if (isActive) setStatus("offline"); };
        realtimeClient.realtime.on("connect", reconnect);
        realtimeClient.realtime.on("disconnect", disconnected);
        realtimeClient.realtime.on("connect_error", disconnected);
        realtimeHandlers.push(
          () => realtimeClient?.realtime.off("connect", reconnect),
          () => realtimeClient?.realtime.off("disconnect", disconnected),
          () => realtimeClient?.realtime.off("connect_error", disconnected),
        );
      } catch {
        if (!isActive) return;
        setStatus(cloudProject ? "offline" : "local");
        // The normal reconnect handler is installed only after the first
        // subscription succeeds. Keep a one-shot retry for an initial outage.
        if (realtimeClient && realtimeLease && !retryInitialSubscription) {
          retryInitialSubscription = () => {
            if (!realtimeClient || !retryInitialSubscription) return;
            realtimeClient.realtime.off("connect", retryInitialSubscription);
            retryInitialSubscription = null;
            void connectInsForge();
          };
          realtimeClient.realtime.on("connect", retryInitialSubscription);
          realtimeHandlers.push(() => {
            if (retryInitialSubscription) realtimeClient?.realtime.off("connect", retryInitialSubscription);
            retryInitialSubscription = null;
          });
        }
      }
    }

    void connectInsForge();

    return () => {
      isActive = false;
      if (cursorPublishTimerRef.current !== null) window.clearTimeout(cursorPublishTimerRef.current);
      cursorPublishTimerRef.current = null;
      if (saveStatusTimerRef.current !== null) window.clearTimeout(saveStatusTimerRef.current);
      saveStatusTimerRef.current = null;
      if (saveFeedbackTimerRef.current !== null) window.clearTimeout(saveFeedbackTimerRef.current);
      saveFeedbackTimerRef.current = null;
      pendingSnapshotRef.current = null;
      void publish({ type: "cursor_move", senderId: clientId, cursor: null });
      sendPresenceLeave();
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("beforeunload", sendPresenceLeave);
      window.removeEventListener("utc2704:profile-changed", handleProfileChanged);
      window.clearInterval(presenceInterval);
      window.clearInterval(cursorCleanupInterval);
      realtimeHandlers.forEach((cleanup) => cleanup());
      realtimeLease?.release();
      realtimeLease = null;
      transportRef.current?.close();
      transportRef.current = null;
    };
  }, [accountId, cloudProject, commitSnapshot, fallbackSnapshot, noteOperation, privacy, renameSelf, storageKey, sessionId]);

  useEffect(() => {
    if (!cloudProject) return;
    let active = true;
    let refreshing = false;
    let refreshAgain = false;
    const refresh = async () => {
      if (refreshing) { refreshAgain = true; return; }
      refreshing = true;
      try {
        do {
          refreshAgain = false;
          // Wait for the latest queue, including edits appended during a wait.
          do { await saveBuffer.whenIdle(); } while (active && saveBuffer.pending() && !cloudFailed.current);
          if (!active || cloudFailed.current) return;
          const serverRevision = await loadCloudRevision(sessionId);
          if (!active) return;
          if (saveBuffer.pending()) { refreshAgain = true; continue; }
          if (!needsCloudReconcile.current && serverRevision <= acknowledgedRevision.current) continue;
          const saved = await loadCloudProject(sessionId);
          if (active && !saveBuffer.pending() && saved.revision >= acknowledgedRevision.current) {
            acknowledgedRevision.current = saved.revision;
            needsCloudReconcile.current = false;
            remoteConflict.current = false;
            commitSnapshot(saved.nodes, saved.edges, saved.revision, saved.updatedAt, saved.title, { scheduleSave: false });
          } else if (saveBuffer.pending()) refreshAgain = true;
        } while (active && refreshAgain);
      } catch { if (active) setCloudError("Could not refresh cloud changes. Reload to retry; your local draft is retained."); }
      finally { refreshing = false; }
    };
    refreshCloudRef.current = () => void refresh();
    const stop = watchCloud(`studio:${sessionId}`, "project_changed", () => void refresh(), live => setStatus(live ? "connected" : "offline"));
    return () => { active = false; refreshCloudRef.current = null; stop(); };
  }, [cloudProject, commitSnapshot, saveBuffer, sessionId]);

  return {
    nodes,
    edges,
    revision,
    title,
    canUndo: historyState.canUndo,
    canRedo: historyState.canRedo,
    recentChanges,
    members,
    cursors,
    status,
    lastSyncedAt,
    renameSelf,
    addNode,
    addEdge,
    updateEdge,
    updateTitle,
    saveState: cloudProject ? (cloudSaving ? "saving" as const : "saved" as const) : saveState,
    cloudError,
    flushCloud,
    deleteNodes,
    deleteEdges,
    moveNode,
    moveNodes,
    formatNodes,
    updateNode,
    updateCursor,
    importSnapshot,
    undo,
    redo,
  };
}
