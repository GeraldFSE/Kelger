"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import type { Connection } from "@xyflow/react";
import { ArrowUpRight, Circle, CircleHelp, Cloud, LoaderCircle, Maximize2, Menu, MousePointer2, RotateCcw, Square } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/app/providers";
import { PresenceAvatarGlyph } from "@/components/presence-avatar";
import { UserMenu } from "@/components/site-nav";
import { GraphCanvas } from "@/components/studio/graph-canvas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CANVAS_HEIGHT, CANVAS_PADDING, CANVAS_WIDTH, snapCanvasPoint } from "@/lib/canvas";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { getPresenceTextColor, useCollaborativeSession, type Collaborator, type SessionPrivacy } from "@/lib/collaborative-session";
import type { InterventionDiagnostics, InterventionResponse, InterventionTrigger } from "@/lib/intervention";
import { createSessionFile, parseSessionFile } from "@/lib/session-file";
import { updateLocalSessionParticipants, type SessionPerson } from "@/lib/session-registry";
import { simulateModel, type SimulationOptions, type SimulationResult } from "@/lib/simulation";
import { getStudyCondition, getStudyEnvironment } from "@/lib/study-environments";
import { cn } from "@/lib/utils";

type ContextPanel = "inspector" | "issues" | "assistant";
type NodeScreenRect = { x: number; y: number; width: number; height: number };
type NodeMenu = { nodeId: string; x: number; y: number };
type EdgeMenu = { edgeId: string; x: number; y: number };
type PendingConnection = { from: string; to: string; x: number; y: number };
type SimulationRun = SimulationResult & {
  runId: string;
  changedVariable: string;
  variantLabel: string;
  parameterValue?: number;
  delay: number;
  modelRevision: number;
  occurredAt: string;
};

const HOTKEY_GROUPS = [
  {
    label: "Canvas",
    items: [
      { keys: ["N"], label: "Add node", detail: "Create a new variable at the next open position." },
      { keys: ["A"], label: "Add arrow", detail: "Start connecting two variables." },
      { keys: ["F"], label: "Format nodes", detail: "Arrange the current model into a tidy layout." },
      { keys: ["?"], label: "Show shortcuts", detail: "Open this keyboard shortcut reference." },
    ],
  },
  {
    label: "Selection",
    items: [
      { keys: ["Delete"], label: "Delete selected nodes", detail: "Remove the selected nodes and their connected arrows." },
      { keys: ["Esc"], label: "Cancel or close", detail: "Exit the current tool, menu, or open overlay." },
      { keys: ["Drag", "empty canvas"], label: "Select an area", detail: "Drag across empty canvas to select multiple nodes." },
    ],
  },
  {
    label: "Navigation",
    items: [
      { keys: ["Space", "drag"], label: "Pan the canvas", detail: "Hold Space while dragging to move the view." },
      { keys: ["Middle mouse", "drag"], label: "Pan the canvas", detail: "Use the middle mouse button to move the view." },
      { keys: ["Scroll"], label: "Zoom the canvas", detail: "Scroll up or down over the canvas." },
    ],
  },
  {
    label: "Editing",
    items: [
      { keys: ["Double-click"], label: "Edit node text", detail: "Open inline text editing on a node." },
      { keys: ["Enter"], label: "Save project title", detail: "Confirm the title while its input is focused." },
      { keys: ["⌘ / Ctrl", "Enter"], label: "Save node text", detail: "Commit node text while editing." },
    ],
  },
  {
    label: "Files",
    items: [
      { keys: ["⌘ / Ctrl", "I"], label: "Import model", detail: "Replace the current canvas with a validated JSON model." },
      { keys: ["⌘ / Ctrl", "E"], label: "Export model", detail: "Download the current canvas as a JSON model." },
    ],
  },
] as const;

const emptyNodes: GraphNode[] = [];
const emptyEdges: GraphEdge[] = [];

function sessionSettingsKey(sessionId: string) {
  return `utc2704:session-settings:${encodeURIComponent(sessionId)}`;
}

function readSessionPrivacy(sessionId: string): SessionPrivacy {
  if (typeof window === "undefined") return "private";
  if (new URLSearchParams(window.location.search).get("access") === "shared") return "shared";
  try {
    const raw = window.localStorage.getItem(sessionSettingsKey(sessionId));
    const parsed = raw ? JSON.parse(raw) as { privacy?: SessionPrivacy } : null;
    return parsed?.privacy === "shared" ? "shared" : "private";
  } catch {
    return "private";
  }
}

const MODEL_NODE_COPY: Record<GraphNode["kind"], { label: string; detail: string }> = {
  variable: { label: "New variable", detail: "Describe the role this variable plays in the system." },
  stock: { label: "New stock", detail: "Describe what accumulates or is held in the system." },
  flow: { label: "New flow", detail: "Describe what changes the stock over time." },
  cloud: { label: "New cloud", detail: "Describe the source or sink outside the model boundary." },
  loop: { label: "New loop", detail: "Describe the reinforcing or balancing feedback loop." },
};

function createModelNode(kind: GraphNode["kind"], position: { x: number; y: number }): GraphNode {
  const nodeId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? `${kind}-${crypto.randomUUID()}`
    : `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const copy = MODEL_NODE_COPY[kind];

  const node: GraphNode = {
    id: nodeId,
    label: copy.label,
    kind,
    x: position.x,
    y: position.y,
    detail: copy.detail,
  };

  if (kind === "stock") {
    node.initialValue = 100;
    node.value = "100";
  }
  if (kind === "flow") {
    node.equation = "10";
    node.value = "10";
  }
  return node;
}

function getFormattedNodePositions(nodes: GraphNode[], edges: GraphEdge[]) {
  const sortedNodes = [...nodes].sort((left, right) => left.label.localeCompare(right.label));
  if (!edges.length) {
    const columns = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(sortedNodes.length))));
    const rowGap = 184;
    const columnGap = 320;
    return sortedNodes.map((node, index) => snapCanvasPoint({
      x: CANVAS_PADDING + 160 + (index % columns) * columnGap,
      y: CANVAS_PADDING + 160 + Math.floor(index / columns) * rowGap,
    })).map((position, index) => ({ nodeId: sortedNodes[index].id, position }));
  }

  const incoming = new Map<string, number>(nodes.map((node) => [node.id, 0]));
  const outgoing = new Map<string, string[]>(nodes.map((node) => [node.id, []]));
  for (const edge of edges) {
    if (!incoming.has(edge.to) || !outgoing.has(edge.from)) continue;
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
    outgoing.get(edge.from)?.push(edge.to);
  }

  const layers = new Map<string, number>();
  const queue = sortedNodes.filter((node) => (incoming.get(node.id) ?? 0) === 0).map((node) => node.id);
  while (queue.length) {
    const nodeId = queue.shift();
    if (!nodeId) continue;
    const currentLayer = layers.get(nodeId) ?? 0;
    for (const targetId of outgoing.get(nodeId) ?? []) {
      layers.set(targetId, Math.max(layers.get(targetId) ?? 0, currentLayer + 1));
      const remaining = (incoming.get(targetId) ?? 0) - 1;
      incoming.set(targetId, remaining);
      if (remaining === 0) queue.push(targetId);
    }
  }

  // A causal loop has no zero-indegree root. Walk each remaining component once
  // so cycles still receive stable columns instead of piling on top of each other.
  for (const node of sortedNodes) {
    if (layers.has(node.id)) continue;
    layers.set(node.id, 0);
    const cycleQueue = [node.id];
    while (cycleQueue.length) {
      const nodeId = cycleQueue.shift();
      if (!nodeId) continue;
      const nextLayer = layers.get(nodeId) ?? 0;
      for (const targetId of outgoing.get(nodeId) ?? []) {
        if (layers.has(targetId)) continue;
        layers.set(targetId, nextLayer + 1);
        cycleQueue.push(targetId);
      }
    }
  }

  const columns = new Map<number, GraphNode[]>();
  for (const node of sortedNodes) {
    const layer = layers.get(node.id) ?? 0;
    columns.set(layer, [...(columns.get(layer) ?? []), node]);
  }
  const maxLayer = Math.max(...columns.keys(), 0);
  const columnGap = Math.min(400, Math.max(240, (CANVAS_WIDTH - CANVAS_PADDING * 2 - 320) / Math.max(maxLayer, 1)));
  const largestColumn = Math.max(...[...columns.values()].map((column) => column.length), 1);
  const rowGap = Math.min(190, Math.max(128, (CANVAS_HEIGHT - CANVAS_PADDING * 2 - 240) / Math.max(largestColumn - 1, 1)));

  return [...columns.entries()].flatMap(([layer, column]) => column.map((node, index) => ({
    nodeId: node.id,
    position: snapCanvasPoint({
      x: CANVAS_PADDING + 160 + layer * columnGap,
      y: CANVAS_PADDING + 160 + index * rowGap,
    }),
  })));
}

export function StudioSession({ sessionId, sharedAccess = false }: { sessionId: string; sharedAccess?: boolean }) {
  const { user } = useAuth();
  const [selectedId, setSelectedId] = useState("");
  const [inspectorAnchor, setInspectorAnchor] = useState<NodeScreenRect | null>(null);
  const [contextPanel, setContextPanel] = useState<ContextPanel>("inspector");
  const [panelOpen, setPanelOpen] = useState(false);
  const [activeTool, setActiveTool] = useState("select");
  const [questionOpen, setQuestionOpen] = useState(false);
  const [pendingLinkId, setPendingLinkId] = useState<string | null>(null);
  const [simulation, setSimulation] = useState<SimulationResult | null>(null);
  const [simulationRuns, setSimulationRuns] = useState<SimulationRun[]>([]);
  const [learnerPrediction, setLearnerPrediction] = useState("");
  const [simulationExplanation, setSimulationExplanation] = useState("");
  const [simulationOpen, setSimulationOpen] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [nodeMenu, setNodeMenu] = useState<NodeMenu | null>(null);
  const [editingNodeId, setEditingNodeId] = useState("");
  const [edgeMenu, setEdgeMenu] = useState<EdgeMenu | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState("");
  const [pendingConnection, setPendingConnection] = useState<PendingConnection | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [clearCanvasOpen, setClearCanvasOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const [privacy, setPrivacy] = useState<SessionPrivacy>(() => sharedAccess ? "shared" : readSessionPrivacy(sessionId));
  const [studyCondition, setStudyCondition] = useState(() => getStudyCondition(sessionId, user?.id));
  const [intervention, setIntervention] = useState<InterventionResponse | null>(null);
  const [interventionLoading, setInterventionLoading] = useState(false);
  const [interventionError, setInterventionError] = useState("");
  const [highlightedNodeIds, setHighlightedNodeIds] = useState<string[]>([]);
  const [highlightedEdgeIds, setHighlightedEdgeIds] = useState<string[]>([]);
  const simulationTimerRef = useRef<number | null>(null);
  const interventionAbortRef = useRef<AbortController | null>(null);
  const participantsSignatureRef = useRef("");
  const { nodes, edges, revision, title: sessionTitle, members, cursors, addNode, addEdge, moveNodes, formatNodes: formatSessionNodes, updateNode, updateEdge, updateTitle, updateCursor, deleteNodes, deleteEdges, saveState, importSnapshot } = useCollaborativeSession(sessionId, emptyNodes, emptyEdges, privacy);
  const sessionCreator = useMemo<SessionPerson | undefined>(() => user ? { id: user.id, name: user.name, email: user.email, avatar: user.avatar, color: user.color } : undefined, [user]);
  const sessionMembers = useMemo<SessionPerson[]>(() => members.map((member) => ({ id: member.id, name: member.label, ...(member.email ? { email: member.email } : {}), avatar: member.avatar ?? "person", color: member.color })), [members]);
  const selectedNode = useMemo(() => nodes.find((node) => node.id === selectedId), [nodes, selectedId]);
  const studyEnvironment = useMemo(() => getStudyEnvironment(studyCondition), [studyCondition]);
  const effectiveContextPanel = studyCondition !== "integrated_ai" && contextPanel === "assistant" ? "inspector" : contextPanel;
  const handleSelectedNodePositionChange = useCallback((position: NodeScreenRect | null) => {
    setInspectorAnchor((current) => {
      if (!position && !current) return current;
      if (position && current && position.x === current.x && position.y === current.y && position.width === current.width && position.height === current.height) return current;
      return position;
    });
  }, []);
  const announce = useCallback((message: string) => {
    toast(message);
  }, []);

  useEffect(() => {
    if (!sessionMembers.length && !sessionCreator) return;
    const signature = JSON.stringify({ createdBy: sessionCreator, members: sessionMembers });
    if (participantsSignatureRef.current === signature) return;
    participantsSignatureRef.current = signature;
    updateLocalSessionParticipants(sessionId, sessionMembers, sessionCreator);
  }, [sessionCreator, sessionId, sessionMembers]);

  const requestIntervention = useCallback(async ({ trigger, question, diagnostics, simulationRuns: requestedSimulationRuns }: { trigger: InterventionTrigger; question?: string; diagnostics?: InterventionDiagnostics; simulationRuns?: Array<Record<string, unknown>> }) => {
    if (studyCondition !== "integrated_ai") return;
    interventionAbortRef.current?.abort();
    const controller = new AbortController();
    interventionAbortRef.current = controller;
    setInterventionLoading(true);
    setInterventionError("");
    try {
      const response = await fetch("/api/intervention", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionId,
          condition: studyCondition,
          trigger,
          question,
          selectedNodeId: selectedId,
          modelRevision: revision,
          taskStage: trigger === "simulation" ? "simulation" : "modelling",
          learnerPrediction,
          parameters: Object.fromEntries(nodes.flatMap((node) => {
            const value = Number(node.value?.replace(/,/g, ""));
            return node.kind === "variable" && Number.isFinite(value) ? [[node.id, value]] : [];
          })),
          delays: Object.fromEntries((requestedSimulationRuns ?? []).flatMap((run) => {
            const name = typeof run.changedVariable === "string" ? run.changedVariable : "";
            return name.toLowerCase().includes("delay") && typeof run.value === "number" && Number.isFinite(run.value) ? [[name, run.value]] : [];
          })),
          recentChanges: [],
          simulationRuns: requestedSimulationRuns,
          nodes,
          edges,
          diagnostics,
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("The guide could not be reached");
      const payload = await response.json() as InterventionResponse;
      if (controller.signal.aborted) return;
      setIntervention(payload);
      setHighlightedNodeIds(payload.decision.targetNodeIds);
      setHighlightedEdgeIds(payload.decision.targetLinkIds);
      if (payload.notice) announce(payload.notice);
      if (payload.message) {
        setContextPanel("assistant");
        setPanelOpen(true);
        announce(payload.source === "ollama" ? "Ollama guide response ready" : "Local guide response ready");
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (controller.signal.aborted) return;
      setInterventionError("The guide is unavailable. Make sure Ollama is running, then try again.");
      announce("The guide is unavailable");
    } finally {
      if (interventionAbortRef.current === controller) {
        interventionAbortRef.current = null;
        setInterventionLoading(false);
      }
    }
  }, [announce, edges, learnerPrediction, nodes, revision, selectedId, sessionId, studyCondition]);

  useEffect(() => () => {
    if (simulationTimerRef.current !== null) window.clearTimeout(simulationTimerRef.current);
    interventionAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    const refreshCondition = () => setStudyCondition(getStudyCondition(sessionId, user?.id));
    window.addEventListener("storage", refreshCondition);
    window.addEventListener("utc2704:study-config-changed", refreshCondition);
    return () => {
      window.removeEventListener("storage", refreshCondition);
      window.removeEventListener("utc2704:study-config-changed", refreshCondition);
    };
  }, [sessionId, user?.id]);

  const exportModel = useCallback(() => {
    const file = createSessionFile(sessionId, sessionTitle, nodes, edges);
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const safeTitle = sessionTitle.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "model";
    anchor.href = objectUrl;
    anchor.download = `nodal-${safeTitle}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
    announce(`Exported ${nodes.length} ${nodes.length === 1 ? "node" : "nodes"} as JSON`);
  }, [announce, edges, nodes, sessionId, sessionTitle]);

  const openImportPicker = useCallback(() => {
    importInputRef.current?.click();
  }, []);

  async function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    try {
      const parsed = parseSessionFile(JSON.parse(await file.text()) as unknown);
      if (!parsed.ok) {
        announce(parsed.error);
        return;
      }
      const hasCurrentModel = nodes.length > 0 || edges.length > 0;
      if (hasCurrentModel && !window.confirm(`Replace the current model with ${parsed.value.nodes.length} ${parsed.value.nodes.length === 1 ? "node" : "nodes"}?`)) return;
      importSnapshot(parsed.value);
      setSelectedId("");
      setEditingNodeId("");
      setPanelOpen(false);
      setNodeMenu(null);
      setEdgeMenu(null);
      setSelectedEdgeId("");
      setPendingLinkId(null);
      setPendingConnection(null);
      setActiveTool("select");
      setSimulation(null);
      setSimulationOpen(false);
      announce(`Imported ${parsed.value.nodes.length} ${parsed.value.nodes.length === 1 ? "node" : "nodes"} and ${parsed.value.edges.length} ${parsed.value.edges.length === 1 ? "arrow" : "arrows"}`);
    } catch {
      announce("Import failed: choose a readable JSON model file.");
    }
  }

  function clearCanvas() {
    if (!nodes.length && !edges.length) {
      setClearCanvasOpen(false);
      announce("Canvas is already empty");
      return;
    }

    importSnapshot({ title: sessionTitle, nodes: [], edges: [] });
    setSelectedId("");
    setEditingNodeId("");
    setPanelOpen(false);
    setNodeMenu(null);
    setEdgeMenu(null);
    setSelectedEdgeId("");
    setPendingLinkId(null);
    setPendingConnection(null);
    setActiveTool("select");
    setSimulation(null);
    setSimulationOpen(false);
    setClearCanvasOpen(false);
    announce("Canvas cleared for everyone in this project");
  }

  function openTitleEditor() {
    setTitleDraft(sessionTitle);
    setTitleEditing(true);
  }

  function finishTitleEdit() {
    const nextTitle = titleDraft.trim();
    if (nextTitle) updateTitle(nextTitle);
    setTitleEditing(false);
  }

  const toggleArrowTool = useCallback(() => {
    if (activeTool === "link") {
      setActiveTool("select");
      setPendingLinkId(null);
      setPendingConnection(null);
      announce("Arrow mode closed");
      return;
    }
    setActiveTool("link");
    setPendingLinkId(null);
    setPendingConnection(null);
    announce("Select a source and target node to add an arrow");
  }, [activeTool, announce]);

  function handleNodeSelect(id: string, position?: { x: number; y: number }) {
    setEditingNodeId("");
    setSelectedId(id);
    setSelectedEdgeId("");
    setEdgeMenu(null);
    setContextPanel("inspector");
    setPanelOpen(false);
    setNodeMenu(null);
    setPendingConnection(null);

    if (activeTool !== "link") {
      if (!position) {
        setNodeMenu(null);
        return;
      }
      const maxX = Math.max(12, window.innerWidth - 320);
      const maxY = Math.max(12, window.innerHeight - 220);
      setNodeMenu({
        nodeId: id,
        x: Math.max(12, Math.min(position.x + 14, maxX)),
        y: Math.max(12, Math.min(position.y + 12, maxY)),
      });
      return;
    }

    setNodeMenu(null);
    if (!pendingLinkId) {
      setPendingLinkId(id);
      announce(`Now choose a second variable to connect to ${nodes.find((node) => node.id === id)?.label ?? "this variable"}`);
      return;
    }
    if (pendingLinkId === id) {
      setPendingLinkId(null);
      announce("Choose two different variables to create a link");
      return;
    }
    const targetPosition = position ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    setPendingConnection({ from: pendingLinkId, to: id, x: targetPosition.x + 16, y: targetPosition.y + 16 });
    setPendingLinkId(null);
    announce("Choose whether this arrow is positive or negative");
  }

  function handleConnect(connection: Connection) {
    const source = connection.source;
    const target = connection.target;
    if (!source || !target || source === target) return;
    const targetElement = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${target}"]`);
    const targetBounds = targetElement?.getBoundingClientRect();
    const x = targetBounds ? targetBounds.right + 16 : window.innerWidth / 2 - 100;
    const y = targetBounds ? targetBounds.top + targetBounds.height / 2 : window.innerHeight / 2 - 70;
    setPendingConnection({ from: source, to: target, x, y });
    setPendingLinkId(null);
    announce("Choose whether this arrow is positive or negative");
  }

  function saveConnectionPolarity(polarity: GraphEdge["polarity"]) {
    if (!pendingConnection || !polarity) return;
    const { from, to } = pendingConnection;
    if (edges.some((edge) => edge.from === from && edge.to === to)) {
      setPendingConnection(null);
      setActiveTool("select");
      announce("Those nodes are already connected");
      return;
    }
    addEdge({ id: `${from}-${to}`, from, to, polarity });
    setPendingConnection(null);
    setActiveTool("select");
    announce(`Arrow added with ${polarity === "+" ? "positive" : "negative"} polarity`);
  }

  function cancelConnectionPolarity() {
    setPendingConnection(null);
    setPendingLinkId(null);
    setActiveTool("select");
    announce("Arrow creation cancelled");
  }

  function handleDeleteNodes(nodeIds: string[]) {
    if (!nodeIds.length) return;
    deleteNodes(nodeIds);
    if (nodeIds.includes(editingNodeId)) setEditingNodeId("");
    if (nodeIds.includes(selectedId)) {
      setSelectedId("");
      setPanelOpen(false);
    }
    setSelectedEdgeId("");
    setEdgeMenu(null);
    setNodeMenu(null);
    if (pendingConnection && nodeIds.some((nodeId) => nodeId === pendingConnection.from || nodeId === pendingConnection.to)) {
      setPendingConnection(null);
    }
    if (pendingLinkId && nodeIds.includes(pendingLinkId)) {
      setPendingLinkId(null);
      setActiveTool("select");
    }
    announce(`${nodeIds.length} ${nodeIds.length === 1 ? "node" : "nodes"} deleted for everyone in this project`);
  }

  function handleDeleteEdges(edgeIds: string[]) {
    if (!edgeIds.length) return;
    deleteEdges(edgeIds);
    if (edgeMenu && edgeIds.includes(edgeMenu.edgeId)) setEdgeMenu(null);
    if (edgeIds.includes(selectedEdgeId)) setSelectedEdgeId("");
    announce(`${edgeIds.length} ${edgeIds.length === 1 ? "arrow" : "arrows"} deleted for everyone in this project`);
  }

  function handleCanvasClick(point: { x: number; y: number }) {
    setEditingNodeId("");
    setSelectedId("");
    setNodeMenu(null);
    setEdgeMenu(null);
    setSelectedEdgeId("");
    if (activeTool !== "add") return;
    const node = createModelNode("variable", snapCanvasPoint(point, { width: 144, height: 64 }));
    addNode(node);
    setSelectedId(node.id);
    setEditingNodeId(node.id);
    setActiveTool("select");
    announce("Variable added for everyone in this project");
  }

  const getNextVariablePosition = useCallback(() => {
    const candidates = Array.from({ length: 48 }, (_, index) => {
      const column = index % 8;
      const row = Math.floor(index / 8);
      return snapCanvasPoint({ x: 480 + column * 192, y: 320 + row * 168 });
    });
    return candidates.find((candidate) => nodes.every((node) => Math.hypot(node.x - candidate.x, node.y - candidate.y) > 170)) ?? candidates[0];
  }, [nodes]);

  const handleAddNode = useCallback((kind: GraphNode["kind"]) => {
    const node = createModelNode(kind, getNextVariablePosition());
    addNode(node);
    setSelectedId(node.id);
    setEditingNodeId(node.id);
    setActiveTool("select");
    setPendingLinkId(null);
    setPendingConnection(null);
    setNodeMenu(null);
    setEdgeMenu(null);
    setSelectedEdgeId("");
    announce(`${MODEL_NODE_COPY[kind].label.replace(/^New /, "")} added for everyone in this project`);
  }, [addNode, announce, getNextVariablePosition]);

  const handleAddVariable = useCallback(() => handleAddNode("variable"), [handleAddNode]);

  const handleSelectTool = useCallback(() => {
    setActiveTool("select");
    setPendingLinkId(null);
    setPendingConnection(null);
  }, []);

  const handleFormatNodes = useCallback(() => {
    if (!nodes.length) {
      announce("Add a variable before formatting the canvas");
      return;
    }
    formatSessionNodes(getFormattedNodePositions(nodes, edges));
    setEditingNodeId("");
    setSelectedId("");
    setNodeMenu(null);
    setEdgeMenu(null);
    setSelectedEdgeId("");
    setPendingLinkId(null);
    setPendingConnection(null);
    setActiveTool("select");
    announce("Nodes formatted into a tidy layout for everyone in this project");
  }, [announce, edges, formatSessionNodes, nodes]);

  useEffect(() => {
    function isTextEntryTarget(target: EventTarget | null) {
      const element = target as HTMLElement | null;
      return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element?.isContentEditable;
    }

    function handleHotkey(event: KeyboardEvent) {
      if (isTextEntryTarget(event.target)) return;

      if (event.key === "Escape") {
        if (helpOpen) {
          setHelpOpen(false);
          return;
        }
        if (shareOpen) {
          setShareOpen(false);
          return;
        }
        if (simulationOpen) {
          setSimulationOpen(false);
          return;
        }
        setActiveTool("select");
        setPendingLinkId(null);
        setPendingConnection(null);
        setNodeMenu(null);
        setEdgeMenu(null);
        setSelectedEdgeId("");
        return;
      }

      if (helpOpen || shareOpen || simulationOpen || titleEditing || editingNodeId || nodeMenu || edgeMenu || pendingConnection) return;
      if (!event.altKey && (event.metaKey || event.ctrlKey)) {
        if (event.key.toLowerCase() === "i") {
          event.preventDefault();
          openImportPicker();
          return;
        }
        if (event.key.toLowerCase() === "e") {
          event.preventDefault();
          exportModel();
          return;
        }
      }
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === "?" || (event.key === "/" && event.shiftKey)) {
        event.preventDefault();
        setHelpOpen(true);
        return;
      }

      switch (event.key.toLowerCase()) {
        case "n":
          event.preventDefault();
          handleAddVariable();
          break;
        case "a":
          event.preventDefault();
          toggleArrowTool();
          break;
        case "f":
          event.preventDefault();
          handleFormatNodes();
          break;
        default:
          break;
      }
    }

    window.addEventListener("keydown", handleHotkey);
    return () => window.removeEventListener("keydown", handleHotkey);
  }, [activeTool, edgeMenu, editingNodeId, exportModel, handleAddVariable, handleFormatNodes, helpOpen, nodeMenu, openImportPicker, pendingConnection, shareOpen, simulationOpen, titleEditing, toggleArrowTool]);

  function openEdgeEditor(edgeId: string, position: { x: number; y: number }) {
    const edge = edges.find((item) => item.id === edgeId);
    if (!edge) return;
    setSelectedId("");
    setSelectedEdgeId(edgeId);
    setNodeMenu(null);
    setPendingConnection(null);
    setPendingLinkId(null);
    setActiveTool("select");
    setEdgeMenu({
      edgeId,
      x: Math.max(12, Math.min(position.x + 14, window.innerWidth - 300)),
      y: Math.max(12, Math.min(position.y + 14, window.innerHeight - 280)),
    });
  }

  function handleEdgeChange(patch: Pick<GraphEdge, "polarity" | "connectionStyle">) {
    if (!edgeMenu) return;
    const edge = edges.find((item) => item.id === edgeMenu.edgeId);
    if (!edge) return;
    updateEdge(edge.id, patch);
    if (patch.polarity) announce(`Arrow polarity changed to ${patch.polarity === "+" ? "positive" : "negative"}`);
    if (patch.connectionStyle) announce(`Arrow connection changed to ${patch.connectionStyle === "smoothstep" ? "stepped" : patch.connectionStyle === "bezier" ? "curved" : "straight"}`);
  }

  function handleDeleteEdge(edgeId: string) {
    handleDeleteEdges([edgeId]);
  }

  function handleNodeContextMenu(id: string, position: { x: number; y: number }) {
    setEditingNodeId("");
    setSelectedId(id);
    setSelectedEdgeId("");
    setEdgeMenu(null);
    setPendingConnection(null);
    setPendingLinkId(null);
    setActiveTool("select");
    setPanelOpen(false);
    setNodeMenu({
      nodeId: id,
      x: Math.max(12, Math.min(position.x + 10, window.innerWidth - 230)),
      y: Math.max(12, Math.min(position.y + 10, window.innerHeight - 230)),
    });
  }

  function startInlineNodeEdit(nodeId: string) {
    setSelectedId(nodeId);
    setEditingNodeId(nodeId);
    setPanelOpen(false);
    setNodeMenu(null);
    setEdgeMenu(null);
    setSelectedEdgeId("");
    setPendingLinkId(null);
    setPendingConnection(null);
    setActiveTool("select");
  }

  function cancelInlineNodeEdit(nodeId: string) {
    setEditingNodeId((current) => current === nodeId ? "" : current);
  }

  function saveNodeLabel(nodeId: string, label: string) {
    const nextLabel = label.trim();
    const currentNode = nodes.find((node) => node.id === nodeId);
    setEditingNodeId("");
    if (!currentNode) return;
    if (!nextLabel) {
      announce("A node needs a name");
      return;
    }
    updateNode(nodeId, { label: nextLabel });
    setNodeMenu(null);
    announce(`Renamed to ${nextLabel} for everyone in this project`);
  }

  function openNodeInspector(nodeId: string) {
    setSelectedId(nodeId);
    setContextPanel("inspector");
    setNodeMenu(null);
    setPanelOpen(true);
  }

  function startNodeLink(nodeId: string) {
    setSelectedId(nodeId);
    setActiveTool("link");
    setPendingLinkId(nodeId);
    setNodeMenu(null);
    announce(`Now choose a second variable to connect to ${nodes.find((node) => node.id === nodeId)?.label ?? "this variable"}`);
  }

  function createSimulationRun(result: SimulationResult, options: SimulationOptions = {}): SimulationRun {
    const parameter = options.parameterId ? nodes.find((node) => node.id === options.parameterId) : undefined;
    const delay = typeof options.delay === "number" && Number.isFinite(options.delay) ? options.delay : 0;
    const changedVariable = parameter?.label ?? (delay > 0 ? "Delivery delay" : "Baseline");
    const variantLabel = parameter && typeof options.parameterValue === "number"
      ? `${parameter.label} = ${options.parameterValue}`
      : delay > 0
        ? `Delay = ${delay}`
        : "Baseline";
    return {
      ...result,
      runId: typeof window !== "undefined" && window.crypto?.randomUUID ? window.crypto.randomUUID() : `run-${Date.now()}`,
      changedVariable,
      variantLabel,
      parameterValue: options.parameterValue,
      delay,
      modelRevision: revision,
      occurredAt: new Date().toISOString(),
    };
  }

  function summarizeSimulationRun(run: SimulationRun) {
    return {
      runId: run.runId,
      changedVariable: run.changedVariable,
      value: run.parameterValue ?? run.delay,
      modelRevision: run.modelRevision,
      summaryMetrics: { start: run.initialUsers, end: run.finalUsers, peak: run.peakUsers, netChange: run.netChange },
      occurredAt: run.occurredAt,
    };
  }

  function runSimulationVariant(options: SimulationOptions) {
    const run = createSimulationRun(simulateModel(nodes, edges, 24, 1, options), options);
    setSimulation(run);
    setSimulationRuns((current) => [...current, run].slice(-6));
    setSimulationOpen(true);
    if (studyCondition === "integrated_ai") {
      void requestIntervention({ trigger: "simulation", diagnostics: { errors: run.errors, warnings: run.warnings }, simulationRuns: [...simulationRuns, run].slice(-6).map(summarizeSimulationRun) });
    }
  }

  function runSimulation() {
    if (isSimulating) return;
    if (nodes.length === 0) {
      announce("Add a stock before running an SFD simulation");
      return;
    }
    setIsSimulating(true);
    simulationTimerRef.current = window.setTimeout(() => {
      simulationTimerRef.current = null;
      const run = createSimulationRun(simulateModel(nodes, edges), {});
      setSimulation(run);
      setSimulationRuns([run]);
      setSimulationOpen(true);
      setIsSimulating(false);
      const stockCount = run.series.filter((series) => series.kind === "stock").length;
      announce(run.errors.length ? "Simulation needs attention before it can be trusted" : `Simulation complete · ${stockCount} stock${stockCount === 1 ? "" : "s"} projected`);
      if (studyCondition === "integrated_ai") {
        void requestIntervention({ trigger: "simulation", diagnostics: { errors: run.errors, warnings: run.warnings }, simulationRuns: [summarizeSimulationRun(run)] });
      }
    }, 180);
  }

  function openShareDialog() {
    const url = new URL(window.location.href);
    if (privacy === "shared") url.searchParams.set("access", "shared");
    else url.searchParams.delete("access");
    setShareUrl(url.toString());
    setLinkCopied(false);
    setShareOpen(true);
  }

  async function copySessionLink() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setLinkCopied(true);
      announce("Project link copied to clipboard");
    } catch {
      const input = document.querySelector<HTMLInputElement>("#share-link");
      input?.focus();
      input?.select();
      announce("Select the project link and copy it from your browser");
    }
  }

  function changePrivacy(nextPrivacy: SessionPrivacy) {
    setPrivacy(nextPrivacy);
    const url = new URL(window.location.href);
    if (nextPrivacy === "shared") url.searchParams.set("access", "shared");
    else url.searchParams.delete("access");
    setShareUrl(url.toString());
    try {
      window.localStorage.setItem(sessionSettingsKey(sessionId), JSON.stringify({ privacy: nextPrivacy }));
    } catch {
      // The project remains private in memory if browser storage is unavailable.
    }
    announce(nextPrivacy === "private" ? "Project is private and local" : "Project can be shared with the project link");
  }

  const isSaving = saveState === "saving";

  return (
    <div className="studio-app">
      <header className="studio-app-header">
        <div className="studio-header-main">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon" className="studio-editor-menu" aria-label="Open studio menu">
                <Menu aria-hidden="true" size={18} strokeWidth={1.7} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="bottom" aria-label="Studio menu">
              <DropdownMenuItem asChild>
                <Link href="/studio">Back to dashboard</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/">Back to landing page</Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Project file</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={openImportPicker}>
                <span>Import JSON</span>
                <DropdownMenuShortcut>⌘ I</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={exportModel}>
                <span>Export JSON</span>
                <DropdownMenuShortcut>⌘ E</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!nodes.length && !edges.length} onSelect={() => setClearCanvasOpen(true)}>
                Clear canvas
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="studio-breadcrumb">
            {titleEditing ? (
              <div className="studio-title-edit">
                <Input
                  className="studio-title-input"
                  value={titleDraft}
                  onChange={(event) => setTitleDraft(event.target.value)}
                  onBlur={finishTitleEdit}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setTitleDraft(sessionTitle);
                      setTitleEditing(false);
                      return;
                    }
                    if (event.key === "Enter") {
                      event.preventDefault();
                      finishTitleEdit();
                    }
                  }}
                  autoFocus
                  aria-label="Project title"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="studio-title-confirm"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={finishTitleEdit}
                  aria-label="Save project title"
                >
                  Done
                </Button>
              </div>
            ) : (
              <Button type="button" variant="ghost" size="sm" className="studio-title-button" onClick={openTitleEditor} aria-label={`Edit project title: ${sessionTitle}`}>
                <strong>{sessionTitle}</strong>
              </Button>
            )}
          </div>
          <div className={cn("studio-header-status", isSaving ? "is-saving" : "is-saved")} aria-live="polite">
            {isSaving ? <LoaderCircle className="studio-save-icon spin-icon" size={12} /> : null}
            <span>{isSaving ? "Saving" : "Saved"}</span>
          </div>
          <Badge className="studio-condition-badge" tone="neutral" title={studyEnvironment.description}>
            {studyEnvironment.label}
          </Badge>
        </div>
        <div className="studio-header-actions">
          <PresenceStack members={members} />
          <span className="t-tt-wrap studio-help-wrap">
            <Button type="button" variant="ghost" size="icon" className="studio-help-button t-tt-trigger" onClick={() => setHelpOpen(true)} aria-label="Keyboard shortcuts" aria-describedby="studio-tooltip-shortcuts" aria-keyshortcuts="?"><CircleHelp aria-hidden="true" size={16} strokeWidth={1.65} /></Button>
            <span className="t-tt" id="studio-tooltip-shortcuts" role="tooltip"><span>Keyboard shortcuts</span><Kbd className="tooltip-kbd">?</Kbd></span>
          </span>
          <Button size="sm" variant="secondary" onClick={openShareDialog}>Share</Button>
          <Button className="studio-simulate-button" size="sm" variant="dark" onClick={runSimulation} disabled={isSimulating}> {isSimulating ? <LoaderCircle className="spin-icon" size={14} /> : null} {isSimulating ? "Running" : "Simulate"}</Button>
          <UserMenu />
        </div>
      </header>

      <Input ref={importInputRef} className="studio-file-input" type="file" accept="application/json,.json" onChange={(event) => void handleImportFile(event)} aria-label="Import model JSON file" />

      <main className="studio-stage" id="main-content">
        <aside className="studio-tools" aria-label="Canvas tools">
          <span className="t-tt-wrap">
            <Button type="button" variant="ghost" size="sm" className={cn("tool-button t-tt-trigger", activeTool === "select" && "is-active")} onClick={handleSelectTool} aria-label="Select" aria-pressed={activeTool === "select"} aria-describedby="studio-tooltip-select"><MousePointer2 aria-hidden="true" size={19} strokeWidth={1.6} /></Button>
            <span className="t-tt" id="studio-tooltip-select" role="tooltip"><span>Select</span></span>
          </span>
          <span className="t-tt-wrap">
            <Button type="button" variant="ghost" size="sm" className="tool-button t-tt-trigger" onClick={handleAddVariable} aria-label="Add node" aria-describedby="studio-tooltip-add-node" aria-keyshortcuts="N"><Circle aria-hidden="true" size={18} strokeWidth={1.6} /></Button>
            <span className="t-tt" id="studio-tooltip-add-node" role="tooltip"><span>Add node</span><Kbd className="tooltip-kbd">N</Kbd></span>
          </span>
          <span className="t-tt-wrap">
            <Button type="button" variant="ghost" size="sm" className={cn("tool-button t-tt-trigger", activeTool === "link" && "is-active")} onClick={toggleArrowTool} aria-label="Add edge" aria-pressed={activeTool === "link"} aria-describedby="studio-tooltip-add-edge" aria-keyshortcuts="A"><ArrowUpRight aria-hidden="true" size={19} strokeWidth={1.6} /></Button>
            <span className="t-tt" id="studio-tooltip-add-edge" role="tooltip"><span>Add edge</span><Kbd className="tooltip-kbd">A</Kbd></span>
          </span>
          <span className="t-tt-wrap">
            <Button type="button" variant="ghost" size="sm" className="tool-button t-tt-trigger" onClick={() => handleAddNode("stock")} aria-label="Add stock" aria-describedby="studio-tooltip-add-stock"><Square aria-hidden="true" size={18} strokeWidth={1.6} /></Button>
            <span className="t-tt" id="studio-tooltip-add-stock" role="tooltip"><span>Add stock</span></span>
          </span>
          <span className="t-tt-wrap">
            <Button type="button" variant="ghost" size="sm" className="tool-button t-tt-trigger" onClick={() => handleAddNode("cloud")} aria-label="Add cloud" aria-describedby="studio-tooltip-add-cloud"><Cloud aria-hidden="true" size={19} strokeWidth={1.6} /></Button>
            <span className="t-tt" id="studio-tooltip-add-cloud" role="tooltip"><span>Add cloud</span></span>
          </span>
          <span className="t-tt-wrap">
            <Button type="button" variant="ghost" size="sm" className="tool-button t-tt-trigger" onClick={() => handleAddNode("flow")} aria-label="Add flow" aria-describedby="studio-tooltip-add-flow"><ArrowUpRight aria-hidden="true" size={19} strokeWidth={1.6} /></Button>
            <span className="t-tt" id="studio-tooltip-add-flow" role="tooltip"><span>Add flow</span></span>
          </span>
          <span className="t-tt-wrap">
            <Button type="button" variant="ghost" size="sm" className="tool-button t-tt-trigger" onClick={() => handleAddNode("loop")} aria-label="Add loop" aria-describedby="studio-tooltip-add-loop"><RotateCcw aria-hidden="true" size={19} strokeWidth={1.6} /></Button>
            <span className="t-tt" id="studio-tooltip-add-loop" role="tooltip"><span>Add loop</span></span>
          </span>
        </aside>

        <section className="studio-canvas-shell" aria-label="Model editor">
          <GraphCanvas nodes={nodes} edges={edges} selectedId={selectedId} editingNodeId={editingNodeId} selectedEdgeId={selectedEdgeId} onSelect={handleNodeSelect} onNodeDoubleClick={startInlineNodeEdit} onNodeEditCancel={cancelInlineNodeEdit} onNodeLabelSave={saveNodeLabel} onCanvasClick={handleCanvasClick} onNodesMove={moveNodes} onNodeContextMenu={handleNodeContextMenu} onConnect={handleConnect} onEdgeSelect={openEdgeEditor} onEdgeContextMenu={openEdgeEditor} onNodesDelete={handleDeleteNodes} onEdgesDelete={handleDeleteEdges} cursors={cursors} onCursorMove={updateCursor} highlightedNodeIds={highlightedNodeIds} highlightedEdgeIds={highlightedEdgeIds} onSelectedNodePositionChange={handleSelectedNodePositionChange} />
          <div className="canvas-helper">Tip: select a variable to inspect its role in the system.</div>
        </section>

        {panelOpen ? (
          <ContextPanelShell
            effectiveContextPanel={effectiveContextPanel}
            studyCondition={studyCondition}
            anchored={effectiveContextPanel === "inspector" && Boolean(selectedNode)}
            anchor={inspectorAnchor}
            anchorId={selectedNode?.id}
            onTabChange={setContextPanel}
            onClose={() => setPanelOpen(false)}
          >
            {effectiveContextPanel === "inspector" && selectedNode ? <InspectorPanel key={selectedNode.id} node={selectedNode} canOfferGuide={studyCondition === "integrated_ai"} onOpenGuide={() => setContextPanel("assistant")} onUpdateNode={updateNode} /> : null}
            {effectiveContextPanel === "issues" ? <IssuesPanel onSelect={(id) => { setSelectedId(id); setContextPanel("inspector"); }} /> : null}
            {effectiveContextPanel === "assistant" && studyCondition === "integrated_ai" ? <AssistantPanel response={intervention} loading={interventionLoading} error={interventionError} questionOpen={questionOpen} setQuestionOpen={setQuestionOpen} onRequest={requestIntervention} /> : null}
          </ContextPanelShell>
        ) : null}
      </main>

      {nodeMenu ? (
        <NodeDropdownMenu
          node={nodes.find((node) => node.id === nodeMenu.nodeId) ?? null}
          position={{ x: nodeMenu.x, y: nodeMenu.y }}
          onEdit={() => startInlineNodeEdit(nodeMenu.nodeId)}
          onOpenInspector={() => openNodeInspector(nodeMenu.nodeId)}
          onStartLink={() => startNodeLink(nodeMenu.nodeId)}
          onDelete={() => handleDeleteNodes([nodeMenu.nodeId])}
          onClose={() => setNodeMenu(null)}
        />
      ) : null}

      {edgeMenu ? (
        <EdgeEditPopover
          edge={edges.find((edge) => edge.id === edgeMenu.edgeId) ?? null}
          position={{ x: edgeMenu.x, y: edgeMenu.y }}
          onChange={handleEdgeChange}
          onDelete={() => handleDeleteEdge(edgeMenu.edgeId)}
          onClose={() => { setEdgeMenu(null); setSelectedEdgeId(""); }}
        />
      ) : null}

      {pendingConnection ? <PolarityPopover position={{ x: pendingConnection.x, y: pendingConnection.y }} onChoose={saveConnectionPolarity} onCancel={cancelConnectionPolarity} /> : null}

      <ShareDialog open={shareOpen} shareUrl={shareUrl} linkCopied={linkCopied} privacy={privacy} onCopy={() => void copySessionLink()} onPrivacyChange={changePrivacy} onClose={() => setShareOpen(false)} />
      <Dialog open={clearCanvasOpen} onOpenChange={setClearCanvasOpen}>
        <DialogContent aria-describedby="clear-canvas-description">
          <DialogHeader>
            <DialogTitle>Clear canvas?</DialogTitle>
            <DialogDescription id="clear-canvas-description">
              This removes all {nodes.length === 1 ? "node" : "nodes"} and {edges.length === 1 ? "arrow" : "arrows"} from this project for everyone connected.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setClearCanvasOpen(false)}>Cancel</Button>
            <Button type="button" variant="dark" onClick={clearCanvas}>Clear canvas</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SimulationPanel result={simulation} runs={simulationRuns} parameters={nodes.filter((node) => node.kind === "variable")} learnerPrediction={learnerPrediction} explanation={simulationExplanation} onPredictionChange={setLearnerPrediction} onExplanationChange={setSimulationExplanation} open={simulationOpen} onClose={() => setSimulationOpen(false)} onRunVariant={runSimulationVariant} />
      <HotkeysDialog open={helpOpen} onClose={() => setHelpOpen(false)} />

    </div>
  );
}

function HotkeysDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;

  return (
    <div className="studio-modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="studio-modal studio-hotkeys-dialog" role="dialog" aria-modal="true" aria-labelledby="hotkeys-dialog-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="studio-modal-header">
          <div className="studio-modal-heading">
            <div><h2 id="hotkeys-dialog-title">Keyboard shortcuts</h2></div>
          </div>
          <Button type="button" variant="ghost" size="sm" className="modal-close-button" aria-label="Close keyboard shortcuts" onClick={onClose}>Close</Button>
        </div>
        <p className="studio-modal-copy hotkeys-dialog-copy">Use these shortcuts to move through the studio without leaving the canvas.</p>
        <div className="hotkey-groups">
          {HOTKEY_GROUPS.map((group) => (
            <section className="hotkey-group" key={group.label} aria-labelledby={`hotkey-group-${group.label.toLowerCase()}`}>
              <h3 id={`hotkey-group-${group.label.toLowerCase()}`}>{group.label}</h3>
              <div className="hotkey-list">
                {group.items.map((item, itemIndex) => (
                  <div className="hotkey-row" key={`${group.label}-${item.label}-${itemIndex}`}>
                    <div className="hotkey-row-copy"><strong>{item.label}</strong><span>{item.detail}</span></div>
                    <KbdGroup className="hotkey-keys">
                      {item.keys.map((key, index) => (
                        <span className="hotkey-key-part" key={key}>
                          {index > 0 ? <span className="hotkey-plus" aria-hidden="true">+</span> : null}
                          <Kbd>{key}</Kbd>
                        </span>
                      ))}
                    </KbdGroup>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}

function PolarityPopover({ position, onChoose, onCancel }: { position: { x: number; y: number }; onChoose: (polarity: "+" | "-") => void; onCancel: () => void }) {
  const left = Math.max(12, Math.min(position.x, window.innerWidth - 286));
  const top = Math.max(12, Math.min(position.y, window.innerHeight - 220));

  return (
    <div className="polarity-popover" style={{ left, top }} role="dialog" aria-label="Choose arrow polarity" onPointerDown={(event) => event.stopPropagation()} onContextMenu={(event) => event.preventDefault()}>
      <div className="polarity-popover-head">
        <div><span className="eyebrow">Systems thinking</span><strong>Arrow polarity</strong></div>
        <Button type="button" variant="ghost" size="sm" className="popover-close-button" aria-label="Cancel arrow creation" onClick={onCancel}>Close</Button>
      </div>
      <p>How does the source affect the target?</p>
      <div className="polarity-options">
        <Button type="button" variant="secondary" className="polarity-option polarity-option--positive" onClick={() => onChoose("+")}>
          <span className="polarity-symbol">+</span>
          <span><strong>Positive</strong><small>Moves in the same direction</small></span>
        </Button>
        <Button type="button" variant="secondary" className="polarity-option polarity-option--negative" onClick={() => onChoose("-")}>
          <span className="polarity-symbol">−</span>
          <span><strong>Negative</strong><small>Moves in the opposite direction</small></span>
        </Button>
      </div>
    </div>
  );
}

function EdgeEditPopover({ edge, position, onChange, onDelete, onClose }: { edge: GraphEdge | null; position: { x: number; y: number }; onChange: (patch: Pick<GraphEdge, "polarity" | "connectionStyle">) => void; onDelete: () => void; onClose: () => void }) {
  if (!edge) return null;
  const left = Math.max(12, Math.min(position.x, window.innerWidth - 300));
  const top = Math.max(12, Math.min(position.y, window.innerHeight - 320));
  const connectionStyle = edge.connectionStyle ?? "smoothstep";

  return (
    <div className="edge-edit-popover" style={{ left, top }} role="dialog" aria-label="Modify arrow" onPointerDown={(event) => event.stopPropagation()} onContextMenu={(event) => event.preventDefault()}>
      <div className="edge-edit-popover-head">
        <div><span className="eyebrow">Modify arrow</span><strong>{edge.polarity ? `${edge.polarity} polarity` : "No polarity"}</strong></div>
          <Button type="button" variant="ghost" size="sm" className="popover-close-button" aria-label="Close arrow editor" onClick={onClose}>Close</Button>
      </div>

      <div className="edge-edit-section">
        <span className="edge-edit-section-label">Polarity</span>
        <div className="edge-choice-row">
          <Button type="button" size="sm" variant={edge.polarity === "+" ? "dark" : "secondary"} className="edge-choice-button" aria-pressed={edge.polarity === "+"} onClick={() => onChange({ polarity: "+" })}>+ Positive</Button>
          <Button type="button" size="sm" variant={edge.polarity === "-" ? "dark" : "secondary"} className="edge-choice-button" aria-pressed={edge.polarity === "-"} onClick={() => onChange({ polarity: "-" })}>− Negative</Button>
        </div>
      </div>

      <div className="edge-edit-section">
        <span className="edge-edit-section-label">Connection style</span>
        <div className="edge-style-grid">
          <Button type="button" size="sm" variant={connectionStyle === "smoothstep" ? "dark" : "secondary"} className="edge-style-button" aria-pressed={connectionStyle === "smoothstep"} onClick={() => onChange({ connectionStyle: "smoothstep" })}><span className="edge-style-swatch edge-style-swatch--smoothstep" />Stepped</Button>
          <Button type="button" size="sm" variant={connectionStyle === "bezier" ? "dark" : "secondary"} className="edge-style-button" aria-pressed={connectionStyle === "bezier"} onClick={() => onChange({ connectionStyle: "bezier" })}><span className="edge-style-swatch edge-style-swatch--bezier" />Curved</Button>
          <Button type="button" size="sm" variant={connectionStyle === "straight" ? "dark" : "secondary"} className="edge-style-button" aria-pressed={connectionStyle === "straight"} onClick={() => onChange({ connectionStyle: "straight" })}><span className="edge-style-swatch edge-style-swatch--straight" />Straight</Button>
        </div>
      </div>

      <Button type="button" variant="ghost" size="sm" className="edge-delete-button" onClick={onDelete}>
        Delete arrow
      </Button>
    </div>
  );
}

function NodeDropdownMenu({ node, position, onEdit, onOpenInspector, onStartLink, onDelete, onClose }: { node: GraphNode | null; position: { x: number; y: number }; onEdit: () => void; onOpenInspector: () => void; onStartLink: () => void; onDelete: () => void; onClose: () => void }) {
  if (!node) return null;

  return (
    <DropdownMenu open onOpenChange={(open) => { if (!open) onClose(); }} modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="node-dropdown-anchor" style={{ left: position.x, top: position.y }} tabIndex={-1} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="bottom" aria-label={`Actions for ${node.label}`}>
        <DropdownMenuLabel>{node.label.replace(/\s+/g, " ")}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onEdit}>
          <span>Edit name</span>
          <DropdownMenuShortcut>Enter</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onStartLink}>
          <span>Start connection</span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onOpenInspector}>
          <span>Open inspector</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="is-danger" onSelect={onDelete}>
          <span>Delete node</span>
          <DropdownMenuShortcut>⌫</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ShareDialog({ open, shareUrl, linkCopied, privacy, onCopy, onPrivacyChange, onClose }: { open: boolean; shareUrl: string; linkCopied: boolean; privacy: SessionPrivacy; onCopy: () => void; onPrivacyChange: (privacy: SessionPrivacy) => void; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  const projectId = shareUrl.split("/").pop() ?? "project";

  return (
    <div className="studio-modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="studio-modal studio-share-dialog" role="dialog" aria-modal="true" aria-labelledby="share-dialog-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="studio-modal-header">
          <div className="studio-modal-heading">
            <div><span className="eyebrow">Project sharing</span><h2 id="share-dialog-title">Share this project</h2></div>
          </div>
          <Button type="button" variant="ghost" size="sm" className="modal-close-button" aria-label="Close share dialog" onClick={onClose}>Close</Button>
        </div>
          <p className="studio-modal-copy">Anyone with this project link can open the same model when sharing is enabled.</p>
        <div className="share-session-meta">
          <span>Project ID</span>
          <code>{projectId}</code>
        </div>
        <label className="studio-modal-label" htmlFor="share-link">Project link</label>
        <div className="share-link-row">
          <Input id="share-link" value={shareUrl} readOnly onFocus={(event) => event.currentTarget.select()} aria-label="Project link to copy" />
          <Button type="button" variant="dark" size="sm" onClick={onCopy}>{linkCopied ? "Copied" : "Copy link"}</Button>
        </div>
        <div className="share-privacy-card">
          <div className="share-privacy-heading"><span className="eyebrow">Access</span><strong>{privacy === "private" ? "Private by default" : "Shared with a link"}</strong></div>
          <p>{privacy === "private" ? "Local only. Keep this project on your device until you choose to share it." : "People with the project link can join when a live connection is available."}</p>
          <div className="share-privacy-options" role="group" aria-label="Project access">
            <Button type="button" size="sm" variant={privacy === "private" ? "dark" : "secondary"} aria-pressed={privacy === "private"} onClick={() => onPrivacyChange("private")}>Private</Button>
            <Button type="button" size="sm" variant={privacy === "shared" ? "dark" : "secondary"} aria-pressed={privacy === "shared"} onClick={() => onPrivacyChange("shared")}>Anyone with link</Button>
          </div>
        </div>
      </section>
    </div>
  );
}

function SimulationPanel({ result, runs, parameters, learnerPrediction, explanation, onPredictionChange, onExplanationChange, open, onClose, onRunVariant }: { result: SimulationResult | null; runs: SimulationRun[]; parameters: GraphNode[]; learnerPrediction: string; explanation: string; onPredictionChange: (value: string) => void; onExplanationChange: (value: string) => void; open: boolean; onClose: () => void; onRunVariant: (options: SimulationOptions) => void }) {
  const [parameterId, setParameterId] = useState(parameters[0]?.id ?? "");
  const [parameterValue, setParameterValue] = useState("10");
  const [delayValue, setDelayValue] = useState("1");
  if (!result) return null;
  const chartWidth = 370;
  const chartHeight = 122;
  const chartRuns: Array<SimulationResult & { variantLabel: string; runId?: string }> = runs.length ? runs : [{ ...result, variantLabel: "Current run" }];
  const stockSeries = result.series.filter((series) => series.kind === "stock");
  const values = chartRuns.flatMap((run) => run.series.filter((series) => series.kind === "stock").flatMap((series) => series.values));
  const minValue = values.length ? Math.min(...values) : 0;
  const maxValue = values.length ? Math.max(...values) : 1;
  const valueRange = Math.max(maxValue - minValue, 1);
  const formatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  const seriesColors = ["#111111", "#4b4b4b", "#777777", "#9a9a9a"];
  const xForIndex = (index: number) => (index / Math.max(result.points.length - 1, 1)) * chartWidth;
  const yForValue = (value: number) => chartHeight - ((value - minValue) / valueRange) * (chartHeight - 16) - 8;

  function runParameterVariant() {
    const value = Number(parameterValue);
    if (!parameterId || !Number.isFinite(value)) return;
    onRunVariant({ parameterId, parameterValue: value });
  }

  function runDelayVariant() {
    const value = Number(delayValue);
    if (!Number.isFinite(value) || value < 0) return;
    onRunVariant({ delay: value });
  }

  return (
    <aside className={cn("simulation-panel t-panel-slide", open && "is-open")} aria-label="Simulation results" aria-hidden={!open}>
      <div className="simulation-panel-head">
        <div><span className="eyebrow">Local SFD · {formatter.format(result.duration)} time units</span><h2>Stock projection</h2></div>
          <Button type="button" variant="ghost" size="sm" className="modal-close-button" aria-label="Close simulation results" onClick={onClose}>Close</Button>
      </div>

      {result.errors.length ? (
        <div className="simulation-message simulation-message--error" role="alert">
          <strong>Fix before trusting this run</strong>
          {result.errors.map((error) => <span key={error}>{error}</span>)}
        </div>
      ) : null}
      {result.warnings.length ? (
        <div className="simulation-message simulation-message--warning" role="status">
          <strong>Model notes</strong>
          {result.warnings.slice(0, 3).map((warning) => <span key={warning}>{warning}</span>)}
          {result.warnings.length > 3 ? <span>+ {result.warnings.length - 3} more note{result.warnings.length - 3 === 1 ? "" : "s"}</span> : null}
        </div>
      ) : null}

      <div className="simulation-variation-panel">
        <div className="simulation-variation-heading"><span className="eyebrow">Compare runs</span><span>{chartRuns.length} saved</span></div>
        <div className="simulation-variation-row">
          <div className="simulation-variation-control">
            <label htmlFor="simulation-parameter">Parameter</label>
            <div className="simulation-option-list" id="simulation-parameter">
              {parameters.length ? parameters.map((parameter) => <Button key={parameter.id} type="button" size="sm" variant={parameterId === parameter.id ? "dark" : "secondary"} onClick={() => setParameterId(parameter.id)}>{parameter.label}</Button>) : <span className="simulation-control-note">Add a variable with a numeric value.</span>}
            </div>
          </div>
          <div className="simulation-variation-control simulation-variation-control--compact">
            <label htmlFor="simulation-parameter-value">Value</label>
            <Input id="simulation-parameter-value" inputMode="decimal" value={parameterValue} onChange={(event) => setParameterValue(event.target.value)} aria-label="Parameter value" />
            <Button type="button" size="sm" variant="secondary" onClick={runParameterVariant} disabled={!parameterId || !parameterValue.trim()}>Run</Button>
          </div>
        </div>
        <div className="simulation-variation-row simulation-variation-row--delay">
          <div className="simulation-variation-control"><label>Delay</label><div className="simulation-option-list" role="group" aria-label="Delay values">{["1", "3", "5"].map((value) => <Button key={value} type="button" size="sm" variant={delayValue === value ? "dark" : "secondary"} onClick={() => setDelayValue(value)}>{value} units</Button>)}</div></div>
          <Button type="button" size="sm" variant="secondary" onClick={runDelayVariant}>Run delay</Button>
        </div>
      </div>

      <div className="simulation-notes">
        <label htmlFor="simulation-prediction">Initial prediction</label>
        <Textarea id="simulation-prediction" rows={2} value={learnerPrediction} onChange={(event) => onPredictionChange(event.target.value)} placeholder="What do you expect the model to do?" />
        <label htmlFor="simulation-explanation">Explanation after comparing</label>
        <Textarea id="simulation-explanation" rows={2} value={explanation} onChange={(event) => onExplanationChange(event.target.value)} placeholder="What changed, and which structure explains it?" />
      </div>

      {stockSeries.length ? (
        <>
          <div className="simulation-stats">
            <div><span>Start</span><strong>{formatter.format(result.initialUsers)}</strong></div>
            <div><span>End</span><strong>{formatter.format(result.finalUsers)}</strong></div>
            <div><span>Net change</span><strong className={result.netChange >= 0 ? "stat-positive" : "stat-negative"}>{result.netChange >= 0 ? "+" : ""}{formatter.format(result.netChange)}</strong></div>
          </div>
          <div className="simulation-chart-wrap">
            <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} role="img" aria-label="Stock levels across the local Euler simulation">
              {[0, 1, 2, 3].map((line) => <line key={line} x1="0" x2={chartWidth} y1={(line / 3) * chartHeight} y2={(line / 3) * chartHeight} className="simulation-grid-line" />)}
              {chartRuns.map((run, runIndex) => {
                const series = run.series.find((candidate) => candidate.kind === "stock");
                if (!series) return null;
                const path = series.values.map((value, index) => `${index === 0 ? "M" : "L"} ${xForIndex(index).toFixed(1)} ${yForValue(value).toFixed(1)}`).join(" ");
                const color = seriesColors[runIndex % seriesColors.length];
                return <g key={run.runId ?? `${run.variantLabel}-${runIndex}`}><path d={path} className="simulation-line" style={{ stroke: color }} />{series.values.filter((_, index) => index === 0 || index === series.values.length - 1).map((value, pointIndex) => <circle key={`${run.variantLabel}-${pointIndex}`} cx={xForIndex(pointIndex === 0 ? 0 : series.values.length - 1)} cy={yForValue(value)} r="3" className="simulation-point" style={{ stroke: color }} />)}</g>;
              })}
            </svg>
            <div className="simulation-axis"><span>0</span><span>{formatter.format(result.duration / 2)}</span><span>{formatter.format(result.duration)}</span></div>
          </div>
          <div className="simulation-legend">
            <span>{chartRuns.map((run, index) => <span key={run.runId ?? `${run.variantLabel}-${index}`}><i className="legend-swatch" style={{ background: seriesColors[index % seriesColors.length] }} /> {run.variantLabel}</span>)}</span>
            <span>Peak {formatter.format(result.peakUsers)}</span>
          </div>
          {result.series.some((series) => series.kind === "flow") ? <div className="simulation-flow-summary"><span className="simulation-flow-summary-label">Rates at end</span>{result.series.filter((series) => series.kind === "flow").map((series) => <span key={series.id}><strong>{series.label}</strong> {formatter.format(series.values.at(-1) ?? 0)}</span>)}</div> : null}
        </>
      ) : <p className="simulation-empty">Add a stock to see the model’s integrated levels here.</p>}
      <p className="simulation-note">Euler integration · Δt {formatter.format(result.timeStep)} · flow → stock adds · stock → flow subtracts.</p>
    </aside>
  );
}

function PresenceStack({ members }: { members: Collaborator[] }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const otherMembers = members.filter((member) => !member.isSelf);

  function setShifts(activeIdx: number | null, phase: "in" | "out") {
    if (!rootRef.current) return;
    const styles = getComputedStyle(document.documentElement);
    const number = (name: string, fallback: number) => {
      const value = Number.parseFloat(styles.getPropertyValue(name));
      return Number.isFinite(value) ? value : fallback;
    };
    const ease = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
    const lift = number("--avatar-lift", -4);
    const falloff = number("--avatar-falloff", 0.45);
    const scale = number("--avatar-scale", 1.05);
    const timingFunction = phase === "out" ? ease("--avatar-ease-out", "cubic-bezier(0.34, 3.85, 0.64, 1)") : ease("--avatar-ease-in", "cubic-bezier(0.22, 1, 0.36, 1)");

    rootRef.current.querySelectorAll<HTMLElement>(".t-avatar").forEach((element, index) => {
      element.style.transitionTimingFunction = timingFunction;
      if (activeIdx === null) {
        element.style.setProperty("--shift", "0px");
        element.style.setProperty("--scale-active", "1");
        return;
      }
      const distance = Math.abs(index - activeIdx);
      element.style.setProperty("--shift", `${(lift * Math.pow(falloff, distance)).toFixed(3)}px`);
      element.style.setProperty("--scale-active", index === activeIdx ? String(scale) : "1");
    });
  }

  function avatarGlyph(member: Collaborator) {
    return <PresenceAvatarGlyph avatar={member.avatar ?? "person"} />;
  }

  if (!otherMembers.length) return null;

  return (
    <div className="connected-people" aria-label={`${members.length} connected ${members.length === 1 ? "person" : "people"}`}>
      <span className="connected-people-copy"><span>Connected</span><strong>{members.length}</strong></span>
      <div className="t-avatar-group connected-people-stack" ref={rootRef} onMouseLeave={() => setShifts(null, "out")}>
        {otherMembers.map((member, index) => (
          <span
            className={`t-avatar presence-avatar${member.isSelf ? " presence-avatar--self" : ""}`}
            key={member.id}
            style={{ backgroundColor: member.color, color: getPresenceTextColor(member.color) }}
            onMouseEnter={() => setShifts(index, "in")}
            role="img"
            aria-label={member.isSelf ? `${member.label} (you)` : member.label}
          >
            {avatarGlyph(member)}
            <span className="presence-avatar-name">{member.label}{member.isSelf ? <span className="presence-avatar-you"> (you)</span> : null}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

type PanelPlacement = "right" | "left" | "above" | "below";

function ContextPanelShell({ effectiveContextPanel, studyCondition, anchored, anchor, anchorId, onTabChange, onClose, children }: { effectiveContextPanel: ContextPanel; studyCondition: string; anchored: boolean; anchor: NodeScreenRect | null; anchorId?: string; onTabChange: (panel: ContextPanel) => void; onClose: () => void; children: ReactNode }) {
  const panelRef = useRef<HTMLElement>(null);
  const [layout, setLayout] = useState<{ placement: PanelPlacement; style: CSSProperties }>(() => ({
    placement: "right",
    style: anchored ? { visibility: "hidden" } : {},
  }));

  const reposition = useCallback(() => {
    if (!anchored) return;
    if (!panelRef.current) {
      setLayout({ placement: "right", style: { visibility: "hidden" } });
      return;
    }

    const resolvedAnchor = anchor ?? (anchorId ? [...document.querySelectorAll<HTMLElement>(".react-flow__node")]
      .find((element) => element.dataset.id === anchorId)?.getBoundingClientRect() : undefined);
    if (!resolvedAnchor) {
      setLayout({ placement: "right", style: { visibility: "hidden" } });
      return;
    }

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    if (viewportWidth <= 720) {
      setLayout({
        placement: "below",
        style: {
          bottom: 12,
          left: 12,
          maxHeight: "calc(100vh - 24px)",
          right: 12,
          top: "auto",
          visibility: "visible",
          width: "auto",
        },
      });
      return;
    }

    const panelRect = panelRef.current.getBoundingClientRect();
    const panelWidth = panelRect.width || 320;
    const panelHeight = panelRect.height || 420;
    const gap = 12;
    const inset = 12;
    const rightSpace = viewportWidth - (resolvedAnchor.x + resolvedAnchor.width) - gap;
    const leftSpace = resolvedAnchor.x - gap;
    const centeredTop = resolvedAnchor.y + resolvedAnchor.height / 2 - panelHeight / 2;
    const sideFitsVertically = centeredTop >= inset && centeredTop + panelHeight <= viewportHeight - inset;
    const belowTop = resolvedAnchor.y + resolvedAnchor.height + gap;
    const aboveTop = resolvedAnchor.y - panelHeight - gap;
    const belowFits = belowTop + panelHeight <= viewportHeight - inset;
    const aboveFits = aboveTop >= inset;
    const maxLeft = Math.max(inset, viewportWidth - panelWidth - inset);
    const maxTop = Math.max(inset, viewportHeight - panelHeight - inset);
    const clamp = (value: number, minimum: number, maximum: number) => Math.min(Math.max(value, minimum), maximum);

    let placement: PanelPlacement;
    let left: number;
    let top: number;
    if (rightSpace >= panelWidth && sideFitsVertically) {
      placement = "right";
      left = resolvedAnchor.x + resolvedAnchor.width + gap;
      top = centeredTop;
    } else if (leftSpace >= panelWidth && sideFitsVertically) {
      placement = "left";
      left = resolvedAnchor.x - panelWidth - gap;
      top = centeredTop;
    } else if (belowFits) {
      placement = "below";
      left = clamp(resolvedAnchor.x + resolvedAnchor.width / 2 - panelWidth / 2, inset, maxLeft);
      top = belowTop;
    } else if (aboveFits) {
      placement = "above";
      left = clamp(resolvedAnchor.x + resolvedAnchor.width / 2 - panelWidth / 2, inset, maxLeft);
      top = aboveTop;
    } else if (rightSpace >= panelWidth) {
      placement = "right";
      left = resolvedAnchor.x + resolvedAnchor.width + gap;
      top = clamp(centeredTop, inset, maxTop);
    } else if (leftSpace >= panelWidth) {
      placement = "left";
      left = resolvedAnchor.x - panelWidth - gap;
      top = clamp(centeredTop, inset, maxTop);
    } else if (viewportHeight - (resolvedAnchor.y + resolvedAnchor.height) >= resolvedAnchor.y) {
      placement = "below";
      left = clamp(resolvedAnchor.x + resolvedAnchor.width / 2 - panelWidth / 2, inset, maxLeft);
      top = clamp(belowTop, inset, maxTop);
    } else {
      placement = "above";
      left = clamp(resolvedAnchor.x + resolvedAnchor.width / 2 - panelWidth / 2, inset, maxLeft);
      top = clamp(aboveTop, inset, maxTop);
    }

    setLayout({
      placement,
      style: {
        bottom: "auto",
        left: `${Math.round(left)}px`,
        right: "auto",
        top: `${Math.round(top)}px`,
        visibility: "visible",
      },
    });
  }, [anchor, anchorId, anchored]);

  useLayoutEffect(() => {
    const frame = window.requestAnimationFrame(reposition);
    if (anchored) window.addEventListener("resize", reposition);
    return () => {
      window.cancelAnimationFrame(frame);
      if (anchored) window.removeEventListener("resize", reposition);
    };
  }, [anchored, reposition]);

  return (
    <aside
      ref={panelRef}
      className={cn("studio-context t-panel-slide is-open", anchored ? "studio-context--anchored" : "studio-context--utility")}
      data-placement={layout.placement}
      style={anchored ? layout.style : undefined}
      aria-label="Context panel"
    >
      <div className="studio-context-header">
        <div className="context-tabs" role="tablist" aria-label="Project context">
          <Button type="button" variant="ghost" size="sm" className={cn("context-tab", effectiveContextPanel === "inspector" && "is-active")} onClick={() => onTabChange("inspector")} role="tab" aria-selected={effectiveContextPanel === "inspector"}>Inspector</Button>
          <Button type="button" variant="ghost" size="sm" className={cn("context-tab", effectiveContextPanel === "issues" && "is-active")} onClick={() => onTabChange("issues")} role="tab" aria-selected={effectiveContextPanel === "issues"}>Issues <span className="context-count">2</span></Button>
          {studyCondition === "integrated_ai" ? <Button type="button" variant="ghost" size="sm" className={cn("context-tab", effectiveContextPanel === "assistant" && "is-active")} onClick={() => onTabChange("assistant")} role="tab" aria-selected={effectiveContextPanel === "assistant"}>Guide</Button> : null}
        </div>
        <Button type="button" variant="ghost" size="sm" className="context-close-button" aria-label="Close context panel" onClick={onClose}>Close</Button>
      </div>
      <div className="context-body">{children}</div>
    </aside>
  );
}

function InspectorPanel({ node, canOfferGuide, onOpenGuide, onUpdateNode }: { node: GraphNode; canOfferGuide: boolean; onOpenGuide: () => void; onUpdateNode: (nodeId: string, patch: Partial<Pick<GraphNode, "value" | "initialValue" | "equation">>) => void }) {
  const [initialValueDraft, setInitialValueDraft] = useState(() => node.initialValue !== undefined ? String(node.initialValue) : node.value ?? "");
  const [equationDraft, setEquationDraft] = useState(() => node.equation ?? (node.kind === "flow" ? node.value ?? "" : ""));
  const [valueDraft, setValueDraft] = useState(() => node.value ?? "");

  function commitInitialValue() {
    const nextValue = Number(initialValueDraft);
    if (!Number.isFinite(nextValue)) return;
    onUpdateNode(node.id, { initialValue: nextValue, value: String(nextValue) });
  }

  function commitEquation() {
    const nextEquation = equationDraft.trim();
    if (!nextEquation) return;
    onUpdateNode(node.id, { equation: nextEquation, value: nextEquation });
  }

  function commitValue() {
    const nextValue = Number(valueDraft);
    if (!Number.isFinite(nextValue)) return;
    onUpdateNode(node.id, { value: String(nextValue) });
  }

  return (
    <div className="inspector-panel">
      <div className="inspector-head">
        <div><span className="eyebrow">Selected element</span><h2>{node.label}</h2></div>
      </div>
      <p className="inspector-detail">{node.detail}</p>
      <dl className="field-list">
        <div className="field-row"><dt>Type</dt><dd>{node.kind}</dd></div>
        {node.kind === "stock" ? <div className="field-row"><dt>Connected rates</dt><dd>Euler integrated</dd></div> : null}
        {node.kind === "flow" ? <div className="field-row"><dt>Rate</dt><dd className="field-value-muted">Evaluated each step</dd></div> : null}
        {node.kind !== "stock" && node.kind !== "flow" ? <div className="field-row"><dt>Value</dt><dd className="field-value-muted">Optional numeric input</dd></div> : null}
      </dl>
      {node.kind === "stock" ? (
        <div className="inspector-equation-section">
          <label className="studio-modal-label" htmlFor={`initial-value-${node.id}`}>Initial level</label>
          <Input id={`initial-value-${node.id}`} type="number" inputMode="decimal" step="any" value={initialValueDraft} onChange={(event) => setInitialValueDraft(event.target.value)} onBlur={commitInitialValue} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitInitialValue(); event.currentTarget.blur(); } }} />
          <span className="inspector-field-hint">The stock starts here at time 0.</span>
        </div>
      ) : null}
      {node.kind === "flow" ? (
        <div className="inspector-equation-section">
          <label className="studio-modal-label" htmlFor={`flow-equation-${node.id}`}>Flow equation</label>
          <Input id={`flow-equation-${node.id}`} value={equationDraft} placeholder="10 or Demand * 0.2" onChange={(event) => setEquationDraft(event.target.value)} onBlur={commitEquation} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitEquation(); event.currentTarget.blur(); } }} />
          <span className="inspector-field-hint">Use node names, TIME, + − × ÷, and functions such as MIN or IF.</span>
        </div>
      ) : null}
      {node.kind === "variable" ? (
        <div className="inspector-equation-section">
          <label className="studio-modal-label" htmlFor={`variable-value-${node.id}`}>Numeric value</label>
          <Input id={`variable-value-${node.id}`} type="number" inputMode="decimal" step="any" value={valueDraft} placeholder="Optional" onChange={(event) => setValueDraft(event.target.value)} onBlur={commitValue} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitValue(); event.currentTarget.blur(); } }} />
          <span className="inspector-field-hint">This value can be referenced by a flow equation.</span>
        </div>
      ) : null}
      {node.kind === "stock" || node.kind === "flow" ? <p className="inspector-sfd-hint"><strong>SFD behavior</strong> Flow → stock adds to the level. Stock → flow subtracts from the level.</p> : null}
      {canOfferGuide ? (
        <>
          <div className="inspector-divider" />
          <div className="inspector-guidance">
            <div><strong>Want a second perspective?</strong><span>Ask the guide about this part of the model.</span></div>
          </div>
          <Button variant="secondary" className="full-button" onClick={onOpenGuide}>Ask the guide</Button>
        </>
      ) : null}
    </div>
  );
}

function IssuesPanel({ onSelect }: { onSelect: (id: string) => void }) {
  return (
    <div className="issues-panel">
      <div className="panel-intro"><Badge tone="coral">Needs attention</Badge><h2>Two open threads</h2><p>Small gaps worth making visible before the model runs.</p></div>
      <div className="issue-list">
        <Button type="button" variant="ghost" size="sm" className="issue-item" onClick={() => onSelect("churn")}>
          <span><strong>Churn has no definition</strong><small>Describe what causes users to leave.</small></span>
        </Button>
        <Button type="button" variant="ghost" size="sm" className="issue-item" onClick={() => onSelect("support")}>
          <span><strong>Support direction is unclear</strong><small>Check whether capacity changes with users.</small></span>
        </Button>
      </div>
    </div>
  );
}

function AssistantPanel({ response, loading, error, questionOpen, setQuestionOpen, onRequest }: { response: InterventionResponse | null; loading: boolean; error: string; questionOpen: boolean; setQuestionOpen: (open: boolean) => void; onRequest: (options: { trigger: InterventionTrigger; question?: string }) => void }) {
  const [question, setQuestion] = useState("");

  function submitQuestion() {
    const nextQuestion = question.trim();
    if (!nextQuestion) return;
    onRequest({ trigger: "request", question: nextQuestion });
    setQuestion("");
    setQuestionOpen(false);
  }

  return (
    <div className="assistant-panel">
      <div className="assistant-line"><div><span className="eyebrow">Integrated guide · Ollama</span><h2>Support that stays with your reasoning.</h2></div></div>
      {response?.message ? (
        <div className="assistant-card assistant-card--response">
          <p>{response.message}</p>
          <span className="assistant-card-note">Grounded in the current model · {response.decision.action.replaceAll("_", " ")}{response.source === "ollama" && response.model ? ` · ${response.model}` : ""}</span>
        </div>
      ) : (
        <div className="assistant-card">
          <p>Ask about a variable, arrow, feedback loop, or simulation result and the guide will inspect the current model.</p>
          <span className="assistant-card-note">Nothing is sent until you ask.</span>
        </div>
      )}
      {loading ? <div className="assistant-loading" role="status"><LoaderCircle className="spin-icon" size={14} /> Reading the current model…</div> : null}
      {error ? <div className="assistant-error" role="alert">{error}</div> : null}
      {!questionOpen ? (
        <div className="assistant-actions">
          <Button size="sm" variant="secondary" onClick={() => onRequest({ trigger: "request" })} disabled={loading}>Try a hint</Button>
          <Button size="sm" variant="ghost" onClick={() => setQuestionOpen(true)} disabled={loading}>Ask a question</Button>
        </div>
      ) : (
        <div className="assistant-input-wrap">
          <label htmlFor="guide-question">Your question</label>
          <Textarea id="guide-question" rows={3} value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); submitQuestion(); } }} placeholder="What happens if support capacity falls?" autoFocus />
          <div className="assistant-input-actions"><Button size="sm" onClick={submitQuestion} disabled={loading || !question.trim()}>Ask guide</Button><Button size="sm" variant="ghost" onClick={() => setQuestionOpen(false)}>Cancel</Button></div>
        </div>
      )}
      <p className="assistant-privacy"><ShieldIcon /> The guide responds only after an explicit request and never edits the model.</p>
    </div>
  );
}

function ShieldIcon() {
  return <span className="shield-icon" aria-hidden="true">✦</span>;
}
