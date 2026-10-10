"use client";

import { ASSISTANT_FEATURE_ENABLED } from "@/lib/product-features";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { configureCloudProject, recordStudyEvent, loadCloudProject, watchCloud, type CloudProject } from "@/lib/cloud-projects";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Connection } from "@xyflow/react";
import { ArrowRightLeft, ArrowUpRight, ChartNoAxesColumn, ChevronsLeftRight, Circle, CircleAlert, CircleHelp, Cloud, LoaderCircle, Maximize2, Menu, MousePointer2, Pause, Play, Redo2, RotateCcw, Sparkles, Square, StepForward, Undo2, X } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/app/providers";
import { PresenceAvatarGlyph } from "@/components/presence-avatar";
import { displayCollaborators } from "@/lib/presence-identity";
import { syncErrorMessage } from "@/lib/sync-error";
import { UserMenu } from "@/components/site-nav";
import { AssistantPanel, type GuideTurn } from "@/components/studio/assistant-panel";
import { flowIdFromValve, GraphCanvas } from "@/components/studio/graph-canvas";
import { SensitivityTornado } from "@/components/studio/sensitivity-tornado";
import { SimulationChart } from "@/components/studio/simulation-chart";
import { ShadowVariableDialog } from "@/components/studio/shadow-variable-dialog";
import { SimulationSection } from "@/components/studio/simulation-section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CANVAS_HEIGHT, CANVAS_PADDING, CANVAS_WIDTH, snapCanvasPoint } from "@/lib/canvas";
import { readAssistantHistory, writeAssistantHistory } from "@/lib/assistant-history";
import { prepareGuideContextWithStatus, type ConversationMemory } from "@/lib/assistant-context";
import { canCreateFlowConnection, isFlowConnectionEndpoint, isPhysicalFlowConnection, type GraphEdge, type GraphNode } from "@/lib/demo-model";
import { getPresenceTextColor, useCollaborativeSession, type Collaborator, type SessionPrivacy } from "@/lib/collaborative-session";
import { createGuidanceTraceExport, listGuidanceTrace, recordGuidanceResponse, recordGuidanceUnavailable } from "@/lib/guidance-trace";
import { normalizeGuideRequest, type GuideChatTurn, type GuideResponse, type GuideTrigger } from "@/lib/guide";
import { diagnoseModel, simulationIssueDiagnostics, type Diagnostic } from "@/lib/model-diagnostics";
import { createSessionFile, parseSessionFile } from "@/lib/session-file";
import { readLocalModelSettings, setLocalSessionPrivacy, updateLocalSessionParticipants, writeLocalModelSettings, type SessionPerson } from "@/lib/session-registry";
import { flowQuantityOptions, inferModelTimeUnit, joinFlowUnits, mergeUnitOptions, projectQuantityOptions, projectUnitOptions, splitFlowUnits, stockUnitOptions, suggestFlowUnits, suggestStockUnits } from "@/lib/unit-suggestions";
import { equationCauses, flowCauses, stockCauses, structuralNetFlow, variableCauses, type Cause } from "@/lib/equation-causes";
import { listSensitivityTargets, runSensitivity2All, SENSITIVITY_DISPLAYS, type SensitivityDisplay, type SensitivityResult } from "@/lib/sensitivity";
import { initialOverrides, reconcileOverrides, runSynthesim, sliderRange, type SliderRange, type SynthesimResult } from "@/lib/synthesim";
import { DEFAULT_MODEL_SETTINGS, fromSimulationSettings, parseModelSettings, TIME_STEP_OPTIONS, TIME_UNITS, toModelSettingsDraft, toSimulationSettings, validateModelSettings, type ModelSettingsDraft, type ModelSettingsField } from "@/lib/model-settings";
import { TimeBoundsFields } from "@/components/studio/time-bounds-fields";
import { listSimulationParameters, MAX_INTEGRATION_STEPS, MAX_SAVED_POINTS, normalizeIdentifier, simulate, type SimulationResult, type SimulationSettings, type SimulationVariation } from "@/lib/simulation";
import { canCompareSimulationRun, createSimulationRun, createSimulationRunExport, toSimulationRunSummary, type SimulationRun } from "@/lib/simulation-runs";
import { normalizeSettings } from "@/lib/sim-model";
import { playbackIndexAtTime } from "@/lib/simulation-playback";
import { anchoredPopoverPosition } from "@/lib/popover-position";
import { DEFAULT_TASK_VERSION, getStudyAssignment, getStudyCondition } from "@/lib/study-environments";
import { cn } from "@/lib/utils";
import { placeNodeInViewport, type VisibleCanvasBounds } from "@/lib/node-placement";
import { LOOP_DIRECTIONS, LOOP_LABEL_PRESETS, loopArrowGeometry, type LoopDirection } from "@/lib/loop-marker";
import { createShadowNode, dependentShadowIds, equivalentArrows, shadowDisplayLabel, shadowOriginal, shadowTargets, type ShadowTarget } from "@/lib/shadow-variables";

type ContextPanel = "inspector" | "issues" | "assistant";
type HighlightSource = "guide" | "issue";
type CanvasHighlight = { nodeIds: string[]; edgeIds: string[]; source: HighlightSource; revision: number };
type FocusRequest = { nodeIds: string[]; token: number };
type SimulationPlaybackFrame = { nodeIds: string[]; edgeIds: string[] };

function createTurnId() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `turn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

type NodeScreenRect = { x: number; y: number; width: number; height: number };
type NodeMenu = { nodeId: string; x: number; y: number };
type EdgeMenu = { edgeId: string; x: number; y: number; mode: "edit" | "context" };
/** Time bounds compared by value: a Simulate run rebuilds the settings object without changing it. */
function sameSimulationSettings(a: SimulationSettings, b: SimulationSettings) {
  return a.initialTime === b.initialTime && a.finalTime === b.finalTime && a.timeStep === b.timeStep && a.savePer === b.savePer && (a.timeUnit ?? "") === (b.timeUnit ?? "");
}

/** The three run buttons in the header, after Vensim's Simulate / SyntheSim / Sensitivity toolbar. */
type SimulationRunKind = "simulate" | "slider" | "sensitivity";
const SIMULATION_RUN_COPY: Record<SimulationRunKind, { label: string; hint: string }> = {
  simulate: { label: "Simulate", hint: "Run the model once with the current settings." },
  slider: { label: "Simulate on each slider change", hint: "Re-run automatically whenever a parameter slider changes." },
  sensitivity: { label: "Simulate on sensitivity", hint: "Sensitivity2All: re-run with every constant at −10 % and +10 % and rank their impact in a tornado graph." },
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
      { keys: ["Drag", "empty canvas"], label: "Select an area", detail: "Drag across empty canvas to select multiple elements with a dotted box." },
    ],
  },
  {
    label: "Navigation",
    items: [
      { keys: ["Space", "drag"], label: "Pan the canvas", detail: "Hold Space while dragging to move the view." },
      { keys: ["Middle mouse", "drag"], label: "Pan the canvas", detail: "Use the middle mouse button to move the view." },
      { keys: ["Scroll"], label: "Pan vertically", detail: "Scroll up or down over the canvas to move the view." },
      { keys: ["Shift", "Scroll"], label: "Pan horizontally", detail: "Hold Shift and scroll to move left or right." },
      { keys: ["⌘ / Ctrl", "Scroll"], label: "Zoom the canvas", detail: "Hold Command or Control and scroll to zoom around the pointer. Trackpad pinch also zooms." },
    ],
  },
  {
    label: "Editing",
    items: [
      { keys: ["Double-click"], label: "Edit node text", detail: "Open inline text editing on a node." },
      { keys: ["Enter"], label: "Save project title", detail: "Confirm the title while its input is focused." },
      { keys: ["⌘ / Ctrl", "Enter"], label: "Save node text", detail: "Commit node text while editing." },
      { keys: ["⌘ / Ctrl", "Z"], label: "Undo last change", detail: "Restore the previous model state." },
      { keys: ["⌘ / Ctrl", "Shift", "Z"], label: "Redo last change", detail: "Reapply a change you undid." },
      { keys: ["⌘ / Ctrl", "Y"], label: "Redo last change", detail: "Alternative redo shortcut used by many keyboards." },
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
const emptyIds: string[] = [];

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
  shadow: { label: "Hidden variable", detail: "" },
};

function downloadJson(fileName: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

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
  // Vensim's loop marker starts as a clockwise "R"; the inspector offers B, R1, B1… and the other direction.
  if (kind === "loop") {
    node.label = "R";
    node.loopDirection = "clockwise";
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

export function StudioSession({ sessionId, sharedAccess = false, cloudProject }: { sessionId: string; sharedAccess?: boolean; cloudProject?: CloudProject }) {
  const router = useRouter();
  const viewportBoundsRef = useRef<(() => VisibleCanvasBounds | null) | null>(null);
  const { user } = useAuth();
  const [selectedId, setSelectedId] = useState("");
  const [inspectorAnchor, setInspectorAnchor] = useState<NodeScreenRect | null>(null);
  const [contextPanel, setContextPanel] = useState<ContextPanel>("inspector");
  const [panelOpen, setPanelOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [activeTool, setActiveTool] = useState("select");
  const [pendingLinkId, setPendingLinkId] = useState<string | null>(null);
  const [simulation, setSimulation] = useState<SimulationResult | null>(null);
  const [simulationRuns, setSimulationRuns] = useState<SimulationRun[]>([]);
  const [simulationDiagnostics, setSimulationDiagnostics] = useState<{ revision: number; diagnostics: Diagnostic[] } | null>(null);
  // Time bounds chosen at project creation: the cloud copy wins, then this device's copy, then the defaults.
  const [simulationSettings, setSimulationSettings] = useState<SimulationSettings>(() => {
    const chosen = parseModelSettings(cloudProject?.modelSettings) ?? readLocalModelSettings(sessionId);
    // A project created before time bounds existed keeps inferring its time unit from the model's own units.
    return chosen ? toSimulationSettings(chosen) : { ...toSimulationSettings(DEFAULT_MODEL_SETTINGS), timeUnit: undefined };
  });
  const [learnerPrediction, setLearnerPrediction] = useState("");
  const [simulationExplanation, setSimulationExplanation] = useState("");
  const [simulationOpen, setSimulationOpen] = useState(false);
  /** Sensitivity2All: the last tornado run, the revision and settings it was computed for, and the display choices. */
  const [sensitivity, setSensitivity] = useState<{ result: SensitivityResult | { errors: string[] }; targetId: string; modelRevision: number; settings: SimulationSettings } | null>(null);
  const [sensitivityDisplay, setSensitivityDisplay] = useState<SensitivityDisplay>("mad");
  const [sensitivityHideZeros, setSensitivityHideZeros] = useState(true);
  const [isSimulating, setIsSimulating] = useState(false);
  /** "Simulate on each slider change": slider values (constant id → value) and the latest live run; null when off. */
  const [synthesim, setSynthesim] = useState<{ overrides: Record<string, number>; ranges: Record<string, SliderRange>; result: SynthesimResult } | null>(null);
  const synthesimFrameRef = useRef<number | null>(null);
  const [simulationPlaybackFrame, setSimulationPlaybackFrame] = useState<SimulationPlaybackFrame>({ nodeIds: [], edgeIds: [] });
  const [nodeMenu, setNodeMenu] = useState<NodeMenu | null>(null);
  const [editingNodeId, setEditingNodeId] = useState("");
  const [edgeMenu, setEdgeMenu] = useState<EdgeMenu | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [clearCanvasOpen, setClearCanvasOpen] = useState(false);
  const [shadowPickerOpen, setShadowPickerOpen] = useState(false);
  // Vensim asks before a second arrow makes a connection a shadow (or its original) already makes.
  const [duplicateArrow, setDuplicateArrow] = useState<{ from: string; to: string; existingIds: string[]; label: string } | null>(null);
  const [modelSettingsOpen, setModelSettingsOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const [privacy, setPrivacy] = useState<SessionPrivacy>(() => cloudProject?.privacy ?? (sharedAccess ? "shared" : readSessionPrivacy(sessionId)));
  const [studyCondition, setStudyCondition] = useState(() => getStudyCondition(sessionId, user?.id));
  const [guideThread, setGuideThread] = useState<GuideTurn[]>([]);
  const guidanceHistoryRef = useRef<GuideChatTurn[]>([]);
  const [workingHistory, setWorkingHistory] = useState<GuideChatTurn[]>([]);
  const [conversationMemory, setConversationMemory] = useState<ConversationMemory>({ summary: "", compactions: 0 });
  const assistantHistoryReadyRef = useRef(false);
  const [loadedHistoryKey, setLoadedHistoryKey] = useState<string | null>(null);
  const [interventionLoading, setInterventionLoading] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [interventionError, setInterventionError] = useState("");
  const [highlight, setHighlight] = useState<CanvasHighlight | null>(null);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const modelRef = useRef<{ nodes: GraphNode[]; edges: GraphEdge[] }>({ nodes: emptyNodes, edges: emptyEdges });
  const simulationTimerRef = useRef<number | null>(null);
  const interventionAbortRef = useRef<AbortController | null>(null);
  const participantsSignatureRef = useRef("");
  const { nodes, edges, revision, title: sessionTitle, members, cursors, recentChanges, addNode, addEdge, moveNodes, formatNodes: formatSessionNodes, updateNode, updateEdge, updateTitle, updateCursor, deleteNodes, deleteEdges, saveState, cloudError, flushCloud, importSnapshot, canUndo, canRedo, undo, redo } = useCollaborativeSession(sessionId, emptyNodes, emptyEdges, privacy, cloudProject, user?.id);
  /** The unit of time for unit suggestions: chosen at creation, else whatever the model already uses. */
  const modelTimeUnit = simulationSettings.timeUnit ?? inferModelTimeUnit(nodes, edges) ?? DEFAULT_MODEL_SETTINGS.timeUnit;
  const sessionCreator = useMemo<SessionPerson | undefined>(() => user ? { id: user.id, name: user.name, email: user.email, avatar: user.avatar, color: user.color } : undefined, [user]);
  const sessionMembers = useMemo<SessionPerson[]>(() => members.map((member) => ({ id: member.id, name: member.label, ...(member.email ? { email: member.email } : {}), avatar: member.avatar ?? "person", color: member.color })), [members]);
  const selectedNode = useMemo(() => nodes.find((node) => node.id === selectedId), [nodes, selectedId]);
  /** Clouds are unnamed sources/sinks with nothing to edit, so they never open the inspector. */
  // Clouds and shadows have nothing to edit: a shadow's name, units and equation belong to its original.
  const inspectableNode = selectedNode?.kind === "cloud" || selectedNode?.kind === "shadow" ? undefined : selectedNode;
  const selectedEdge = useMemo(() => edges.find((edge) => edge.id === selectedEdgeId), [edges, selectedEdgeId]);
  const diagnostics = useMemo(() => diagnoseModel(nodes, edges), [edges, nodes]);
  useEffect(() => {
    modelRef.current = { nodes, edges };
  }, [edges, nodes]);

  // AI-08: highlights only ever point at elements that still exist. The live
  // highlight is derived from the stored one, so a deleted element drops out
  // immediately and an empty result reads as no highlight at all.
  const liveHighlight = useMemo(() => {
    if (!highlight) return null;
    if (highlight.source === "guide" && (!ASSISTANT_FEATURE_ENABLED || studyCondition !== "integrated_ai")) return null;
    const nodeIds = highlight.nodeIds.filter((id) => nodes.some((node) => node.id === id));
    const edgeIds = highlight.edgeIds.filter((id) => edges.some((edge) => edge.id === id));
    if (!nodeIds.length && !edgeIds.length) return null;
    return { ...highlight, nodeIds, edgeIds };
  }, [edges, highlight, nodes, studyCondition]);
  const highlightedNodeIds = liveHighlight?.nodeIds ?? emptyIds;
  const highlightedEdgeIds = liveHighlight?.edgeIds ?? emptyIds;
  const highlightedNodes = useMemo(() => nodes.filter((node) => highlightedNodeIds.includes(node.id)), [highlightedNodeIds, nodes]);
  const highlightedEdges = useMemo(() => edges.filter((edge) => highlightedEdgeIds.includes(edge.id)), [edges, highlightedEdgeIds]);
  const assistantErrorDiagnostics = useMemo(() => {
    if ((!ASSISTANT_FEATURE_ENABLED || studyCondition !== "integrated_ai")) return [];
    const seen = new Set<string>();
    const latestSimulationDiagnostics = simulationDiagnostics?.revision === revision ? simulationDiagnostics.diagnostics : [];
    return [...diagnostics.filter((diagnostic) => diagnostic.severity === "error"), ...latestSimulationDiagnostics].filter((diagnostic) => {
      const key = `${diagnostic.code}:${diagnostic.message}:${diagnostic.nodeIds.join(",")}:${diagnostic.linkIds.join(",")}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [diagnostics, revision, simulationDiagnostics, studyCondition]);
  const assistantErrorNodeIds = useMemo(() => [...new Set(assistantErrorDiagnostics.flatMap((diagnostic) => diagnostic.nodeIds))], [assistantErrorDiagnostics]);
  const assistantErrorEdgeIds = useMemo(() => [...new Set(assistantErrorDiagnostics.flatMap((diagnostic) => diagnostic.linkIds))], [assistantErrorDiagnostics]);
  // Equation problems are shown under the equation box, independent of the assistant.
  const equationIssuesByElement = useMemo(() => {
    const messages = new Map<string, string[]>();
    for (const diagnostic of diagnostics) {
      if (diagnostic.code !== "equation_invalid" && diagnostic.code !== "equation_unknown_reference" && diagnostic.code !== "equation_missing" && diagnostic.code !== "flow_missing_equation") continue;
      for (const id of [...diagnostic.nodeIds, ...diagnostic.linkIds]) messages.set(id, [...(messages.get(id) ?? []), diagnostic.message]);
    }
    return messages;
  }, [diagnostics]);
  // Unit mismatches are shown where the learner edits units, independent of the assistant.
  const unitIssuesByElement = useMemo(() => {
    const messages = new Map<string, string[]>();
    for (const diagnostic of diagnostics) {
      if (diagnostic.code !== "units_invalid") continue;
      for (const id of [...diagnostic.nodeIds, ...diagnostic.linkIds]) messages.set(id, [...(messages.get(id) ?? []), diagnostic.message]);
    }
    // The stock/flow mismatch names the fix; an equation-dimension error is usually its consequence.
    for (const [id, list] of messages) messages.set(id, [...list].sort((left, right) => Number(right.includes("do not match")) - Number(left.includes("do not match"))));
    return messages;
  }, [diagnostics]);
  const errorMessagesByNode = useMemo(() => {
    const messages = new Map<string, string[]>();
    for (const diagnostic of assistantErrorDiagnostics) {
      for (const nodeId of diagnostic.nodeIds) messages.set(nodeId, [...(messages.get(nodeId) ?? []), diagnostic.message]);
    }
    return messages;
  }, [assistantErrorDiagnostics]);
  const errorMessagesByEdge = useMemo(() => {
    const messages = new Map<string, string[]>();
    for (const diagnostic of assistantErrorDiagnostics) {
      for (const edgeId of diagnostic.linkIds) messages.set(edgeId, [...(messages.get(edgeId) ?? []), diagnostic.message]);
    }
    return messages;
  }, [assistantErrorDiagnostics]);

  // The assistant conversation is a local project convenience, not part of
  // the collaborative model or study database. A condition change gets a
  // fresh conversation so one study treatment cannot inherit another's chat.
  useEffect(() => {
    assistantHistoryReadyRef.current = false;
    if ((!ASSISTANT_FEATURE_ENABLED || studyCondition !== "integrated_ai")) {
      guidanceHistoryRef.current = [];
      assistantHistoryReadyRef.current = true;
      return;
    }
    let cancelled = false;
    void readAssistantHistory(sessionId, studyCondition).then((saved) => {
      if (cancelled) return;
      guidanceHistoryRef.current = saved.history;
      setWorkingHistory(saved.history);
      setConversationMemory(saved.context ?? { summary: "", compactions: 0 });
      setGuideThread(saved.thread);
      assistantHistoryReadyRef.current = true;
      setLoadedHistoryKey(`${sessionId}:${studyCondition}`);
      setInterventionError("");
    }).catch(() => {
      if (!cancelled) setInterventionError("Could not load saved chat. Reload to retry. Your model is still available.");
    });
    return () => { cancelled = true; assistantHistoryReadyRef.current = false; };
  }, [sessionId, studyCondition]);

  useEffect(() => {
    if (!assistantHistoryReadyRef.current || (!ASSISTANT_FEATURE_ENABLED || studyCondition !== "integrated_ai")) return;
    let cancelled = false;
    void writeAssistantHistory(sessionId, studyCondition, guideThread, guidanceHistoryRef.current, conversationMemory).catch(() => {
      if (!cancelled) setInterventionError("Chat could not be saved on this device. Keep this tab open to retain the conversation.");
    });
    return () => { cancelled = true; };
  }, [guideThread, sessionId, studyCondition, conversationMemory]);

  async function deleteChat(id?: string) {
    if (interventionLoading || !assistantHistoryReadyRef.current) throw new Error("Chat is busy");
    await writeAssistantHistory(sessionId, studyCondition, guideThread, guidanceHistoryRef.current, conversationMemory, id ?? "all");
    const saved = await readAssistantHistory(sessionId, studyCondition);
    guidanceHistoryRef.current = saved.history;
    setWorkingHistory(saved.history);
    setConversationMemory(saved.context ?? { summary: "", compactions: 0 });
    setGuideThread(saved.thread);
    setInterventionError("");
    announce(id ? "Message deleted" : "Chat cleared");
  }

  const errorCount = diagnostics.filter((diagnostic) => diagnostic.severity === "error").length;
  const issuesAvailable = true;
  const effectiveContextPanel = contextPanel === "assistant" && (!ASSISTANT_FEATURE_ENABLED || studyCondition !== "integrated_ai")
    ? "inspector"
    : contextPanel === "issues" && !issuesAvailable
      ? "inspector"
      : contextPanel;
  const assistantPanelIsOpen = assistantOpen && (ASSISTANT_FEATURE_ENABLED && studyCondition === "integrated_ai");
  const handleSelectedNodePositionChange = useCallback((position: NodeScreenRect | null) => {
    setInspectorAnchor((current) => {
      if (!position && !current) return current;
      if (position && current && position.x === current.x && position.y === current.y && position.width === current.width && position.height === current.height) return current;
      return position;
    });
  }, []);
  /** Visible toast: errors, guidance and mode changes. */
  const announce = useCallback((message: string) => {
    toast(message);
  }, []);
  /** Routine edit confirmations go to a screen-reader live region only; the canvas already shows the change. */
  const [liveNote, setLiveNote] = useState("");
  const note = useCallback((message: string) => {
    setLiveNote("");
    window.requestAnimationFrame(() => setLiveNote(message));
  }, []);

  const focusHighlight = useCallback(() => {
    if (!liveHighlight) return;
    const endpointIds = liveHighlight.edgeIds.flatMap((edgeId) => {
      const edge = edges.find((item) => item.id === edgeId);
      return edge ? [edge.from, edge.to] : [];
    });
    const nodeIds = [...new Set([...liveHighlight.nodeIds, ...endpointIds])];
    if (!nodeIds.length) return;
    setFocusRequest((current) => ({ nodeIds, token: (current?.token ?? 0) + 1 }));
  }, [edges, liveHighlight]);

  const clearHighlight = useCallback(() => {
    setHighlight(null);
    announce("Highlight cleared");
  }, [announce]);

  const removeHighlight = useCallback((id: string, kind: "node" | "edge") => {
    setHighlight((current) => {
      if (!current) return null;
      const nodeIds = kind === "node" ? current.nodeIds.filter((nodeId) => nodeId !== id) : current.nodeIds;
      const edgeIds = kind === "edge" ? current.edgeIds.filter((edgeId) => edgeId !== id) : current.edgeIds;
      return nodeIds.length || edgeIds.length ? { ...current, nodeIds, edgeIds } : null;
    });
    if (kind === "node") setSelectedId((current) => current === id ? "" : current);
    else setSelectedEdgeId((current) => current === id ? "" : current);
    announce("Element removed from focus");
  }, [announce]);

  useEffect(() => {
    if (!sessionMembers.length && !sessionCreator) return;
    const signature = JSON.stringify({ createdBy: sessionCreator, members: sessionMembers });
    if (participantsSignatureRef.current === signature) return;
    participantsSignatureRef.current = signature;
    updateLocalSessionParticipants(sessionId, sessionMembers, sessionCreator);
  }, [sessionCreator, sessionId, sessionMembers]);

  const requestIntervention = useCallback(async ({ trigger, question, contextNodeIds, diagnostics, simulationRuns: requestedSimulationRuns }: { trigger: GuideTrigger; question?: string; contextNodeIds?: string[]; diagnostics?: Diagnostic[]; simulationRuns?: Array<Record<string, unknown>> }) => {
    if ((!ASSISTANT_FEATURE_ENABLED || studyCondition !== "integrated_ai")) return;
    if (cloudProject && (saveState === "saving" || cloudError)) {
      setInterventionError("Wait for the model to finish saving before asking the assistant.");
      return;
    }
    if (!assistantHistoryReadyRef.current) {
      setInterventionError("Chat history is not ready. Please wait, or reload if it could not be loaded.");
      return;
    }
    interventionAbortRef.current?.abort();
    const controller = new AbortController();
    interventionAbortRef.current = controller;
    setInterventionLoading(true);
    setInterventionError("");
    const attachedNodes = nodes.filter((node) => contextNodeIds?.includes(node.id)).slice(0, 8);
    const contextNote = attachedNodes.length ? `\n\nContext: ${attachedNodes.map((node) => `@${node.label.replace(/\s+/g, " ").trim()} (${node.id})`).join(", ")}` : "";
    const learnerTurn: GuideTurn = trigger === "simulation"
      ? { id: createTurnId(), role: "learner", kind: "simulation", text: "Ran a simulation", at: new Date().toISOString() }
      : question
        ? { id: createTurnId(), role: "learner", kind: "question", text: question + contextNote, at: new Date().toISOString() }
        : { id: createTurnId(), role: "learner", kind: "step", text: "Asked for the next step" + contextNote, at: new Date().toISOString() };
    setGuideThread((current) => [...current, learnerTurn]);
    const taskVersion = cloudProject?.taskVersion ?? getStudyAssignment(sessionId)?.taskVersion ?? DEFAULT_TASK_VERSION;
    const taskStage = trigger === "simulation" ? "simulation" : "modelling";
    const traceInput = { sessionId, condition: studyCondition, taskVersion, taskStage, trigger, modelRevision: revision, question };
    try {
      const pendingRequest = {
          sessionId,
          condition: studyCondition,
          trigger,
          question,
          selectedNodeId: selectedId,
          contextNodeIds: attachedNodes.map((node) => node.id),
          modelRevision: revision,
          taskVersion,
          taskStage,
          learnerPrediction,
          parameters: Object.fromEntries(nodes.flatMap((node) => {
            const value = Number(node.value?.replace(/,/g, ""));
            return node.kind === "variable" && Number.isFinite(value) ? [[node.id, value]] : [];
          })),
          delays: Object.fromEntries((requestedSimulationRuns ?? simulationRuns.slice(-6).map(toSimulationRunSummary)).flatMap((run) => {
            const name = typeof run.changedVariable === "string" ? run.changedVariable : "";
            return (run.kind === "delay" || name.toLowerCase().includes("delay")) && typeof run.value === "number" && Number.isFinite(run.value) ? [[name, run.value]] : [];
          })),
          recentChanges,
          history: guidanceHistoryRef.current,
          summary: conversationMemory.summary,
          compactions: conversationMemory.compactions,
          simulationRuns: requestedSimulationRuns ?? simulationRuns.slice(-6).map(toSimulationRunSummary),
          nodes,
          edges,
          diagnostics,
        };
      const normalizedRequest = normalizeGuideRequest(pendingRequest);
      if (!normalizedRequest) throw new Error("Invalid guide request");
      const prepared = await prepareGuideContextWithStatus(normalizedRequest, diagnoseModel(nodes, edges), active => {
        if (interventionAbortRef.current === controller) setCompacting(active);
      });
      if (controller.signal.aborted) return;
      const response = await fetch("/api/intervention", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...pendingRequest, history: prepared.request.history, summary: prepared.request.summary, compactions: prepared.request.compactions }),
        signal: controller.signal,
      });
      if (!response.ok) {
        if (response.status === 413) throw new Error("CONTEXT_TOO_LARGE");
        let stage = `http_${response.status}`;
        try {
          const failure = await response.json() as { stage?: unknown; code?: unknown };
          if (failure.code === "ASSISTANCE_PAUSED" || failure.code === "ASSISTANCE_STATUS_UNAVAILABLE") {
            recordGuidanceUnavailable(traceInput, failure.code === "ASSISTANCE_PAUSED" ? "assistance_paused" : "assistance_status");
            throw new Error(failure.code);
          }
          if (typeof failure.stage === "string") stage = failure.stage;
        } catch (error) {
          if (error instanceof Error && ["ASSISTANCE_PAUSED", "ASSISTANCE_STATUS_UNAVAILABLE"].includes(error.message)) throw error;
          // Keep the HTTP status as the failure stage.
        }
        if (!controller.signal.aborted) recordGuidanceUnavailable(traceInput, stage);
        throw new Error("The guide could not be reached");
      }
      const payload = await response.json() as GuideResponse;
      if (controller.signal.aborted) return;
      recordGuidanceResponse(traceInput, payload);
      // The chat history the model sees: what the learner asked, then what the guide said.
      const learnerContent = (question?.trim() || (trigger === "simulation" ? "I just ran a simulation. What should I look at in the result?" : "Give me the next step.")) + contextNote;
      guidanceHistoryRef.current = [...(payload.context?.history ?? guidanceHistoryRef.current), { role: "user" as const, content: learnerContent }, { role: "assistant" as const, content: payload.message }];
      setWorkingHistory(guidanceHistoryRef.current);
      if (payload.context) {
        setConversationMemory({ summary: payload.context.summary, compactions: payload.context.compactions });
        if (payload.context.compacted) announce("Older chat context compacted. Original messages remain in History.");
      }
      // Validate against the live model: the learner may have edited while waiting.
      const live = modelRef.current;
      const nodeIds = payload.highlightNodeIds.filter((id) => live.nodes.some((node) => node.id === id));
      const edgeIds = payload.highlightLinkIds.filter((id) => live.edges.some((edge) => edge.id === id));
      setHighlight(nodeIds.length || edgeIds.length ? { nodeIds, edgeIds, source: "guide", revision } : null);
      if (payload.message) {
        const highlightNames = [
          ...live.nodes.filter((node) => nodeIds.includes(node.id)).map((node) => node.label.replace(/\s+/g, " ").trim()),
          ...live.edges.filter((edge) => edgeIds.includes(edge.id)).map((edge) => edge.label?.trim() || "an arrow"),
        ];
        const guideTurn: GuideTurn = { id: createTurnId(), role: "guide", text: payload.message, highlightNames, ...(payload.highlightReason && highlightNames.length ? { highlightReason: payload.highlightReason } : {}), source: payload.source, model: payload.model, at: new Date().toISOString() };
        setGuideThread((current) => [...current, guideTurn]);
        announce("Assistant response ready");
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (controller.signal.aborted) return;
      if (!(error instanceof Error && ["The guide could not be reached", "ASSISTANCE_PAUSED", "ASSISTANCE_STATUS_UNAVAILABLE"].includes(error.message))) recordGuidanceUnavailable(traceInput, error instanceof Error && error.message === "CONTEXT_TOO_LARGE" ? "context_limit" : "network");
      setInterventionError(error instanceof Error && error.message === "ASSISTANCE_PAUSED" ? "AI assistance is paused by the administrator. Modelling and simulation are still available." : error instanceof Error && error.message === "ASSISTANCE_STATUS_UNAVAILABLE" ? "Assistance availability could not be checked. Try again when connected." : error instanceof Error && error.message === "CONTEXT_TOO_LARGE" ? "The model and recent messages exceed the working context budget. Shorten long model text or your question, then try again. Your chat history is unchanged." : "The assistant is unavailable right now. Try again in a moment.");
      announce("The assistant is unavailable");
    } finally {
      if (interventionAbortRef.current === controller) {
        interventionAbortRef.current = null;
        setInterventionLoading(false);
        setCompacting(false);
      }
    }
  }, [announce, cloudProject, cloudError, conversationMemory, saveState, edges, learnerPrediction, nodes, recentChanges, revision, selectedId, sessionId, simulationRuns, studyCondition]);

  useEffect(() => () => {
    if (simulationTimerRef.current !== null) window.clearTimeout(simulationTimerRef.current);
    interventionAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    const refreshCondition = () => {
      if (cloudProject) return;
      const nextCondition = getStudyCondition(sessionId, user?.id);
      setStudyCondition((current) => {
        // A condition change is a new study context; do not carry escalation across it.
        if (current !== nextCondition) {
          assistantHistoryReadyRef.current = false;
          setLoadedHistoryKey(null);
          guidanceHistoryRef.current = [];
          setGuideThread([]);
          setInterventionError("");
        }
        return nextCondition;
      });
    };
    window.addEventListener("storage", refreshCondition);
    window.addEventListener("utc2704:study-config-changed", refreshCondition);
    return () => {
      window.removeEventListener("storage", refreshCondition);
      window.removeEventListener("utc2704:study-config-changed", refreshCondition);
    };
  }, [cloudProject, sessionId, user?.id]);

  useEffect(() => {
    if (!cloudProject) return;
    let active = true;
    const refresh = () => void loadCloudProject(sessionId).then((p) => {
      if (!active) return;
      setStudyCondition(getStudyCondition(sessionId));
    }).catch(() => {});
    const stop = watchCloud(`studio:${sessionId}`, "project_changed", refresh, () => {});
    return () => { active = false; stop(); };
  }, [cloudProject, sessionId]);

  const safeTitle = sessionTitle.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "model";

  const exportModel = useCallback(() => {
    const file = createSessionFile(sessionId, sessionTitle, nodes, edges);
    downloadJson(`kelger-${safeTitle}.json`, file);
    announce(`Exported ${nodes.length} ${nodes.length === 1 ? "node" : "nodes"} as JSON`);
  }, [announce, edges, nodes, safeTitle, sessionId, sessionTitle]);

  const [traceCount, setTraceCount] = useState(0);
  useEffect(() => {
    const refresh = () => setTraceCount(listGuidanceTrace(sessionId).length);
    const frame = window.requestAnimationFrame(refresh);
    window.addEventListener("utc2704:guidance-trace-changed", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("utc2704:guidance-trace-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [sessionId]);

  const exportGuidanceTrace = useCallback(() => {
    const trace = createGuidanceTraceExport(sessionId);
    if (!trace.entryCount) {
      announce("No assistant turns recorded for this project yet");
      return;
    }
    downloadJson(`kelger-${safeTitle}-assistant-trace.json`, trace);
    announce(`Exported ${trace.entryCount} assistant ${trace.entryCount === 1 ? "turn" : "turns"} as JSON`);
  }, [announce, safeTitle, sessionId]);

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
      announce("Arrow mode closed");
      return;
    }
    setActiveTool("link");
    setPendingLinkId(null);
    announce("Select a source and target to add a causal arrow");
  }, [activeTool, announce]);

  const toggleFlowTool = useCallback(() => {
    if (activeTool === "flow") {
      setActiveTool("select");
      setPendingLinkId(null);
      announce("Flow mode closed");
      return;
    }
    setActiveTool("flow");
    setPendingLinkId(null);
    announce("Select a stock or cloud, then another stock or cloud to add a flow");
  }, [activeTool, announce]);

  function createConnection(from: string, to: string, _position: { x: number; y: number }, mode: "link" | "flow") {
    void _position;
    const sourceNode = nodes.find((node) => node.id === from);
    const targetNode = nodes.find((node) => node.id === to);
    // A causal arrow may end on a flow's valve: an information link into the rate.
    const targetFlow = !targetNode && mode === "link" ? edges.find((edge) => edge.id === to && edge.kind === "flow") : undefined;
    if (!sourceNode || (!targetNode && !targetFlow)) return;
    // As in Vensim, a shadow only gives: its causes live with the original.
    if (targetNode?.kind === "shadow") {
      setPendingLinkId(null);
      setActiveTool("select");
      announce(`${shadowDisplayLabel(targetNode, nodes)} is a hidden variable, so nothing can point into it. Draw the arrow into the original instead.`);
      return;
    }
    // Any variable or stock may inform a rate (Inventory → Sales is the classic case); a cloud has no value to offer.
    if (targetFlow && sourceNode.kind === "cloud") {
      announce("A cloud has no value, so it cannot inform a flow");
      return;
    }
    if (edges.some((edge) => edge.from === from && edge.to === to)) {
      setPendingLinkId(null);
      setActiveTool("select");
      announce("Those nodes are already connected");
      return;
    }

    if (mode === "flow") {
      if (!canCreateFlowConnection(sourceNode, targetNode)) {
        announce("A flow must connect a stock to a stock or cloud");
        return;
      }
      const flowLabels = new Set(edges.filter((edge) => edge.kind === "flow").map((edge) => edge.label?.trim()).filter(Boolean));
      let flowLabel = "New flow";
      let flowNumber = 2;
      while (flowLabels.has(flowLabel)) {
        flowLabel = `New flow ${flowNumber}`;
        flowNumber += 1;
      }
      const flow: GraphEdge = { id: `${from}-${to}`, from, to, kind: "flow", label: flowLabel, equation: "10" };
      // Suggest the stock's units per model time unit so the flow starts dimensionally consistent.
      const suggestion = suggestFlowUnits(flow, nodes, modelTimeUnit);
      addEdge(suggestion ? { ...flow, units: suggestion.units } : flow);
      setPendingLinkId(null);
      setActiveTool("select");
      note("Flow added; select its label to edit the rate equation");
      return;
    }

    if (targetNode && isPhysicalFlowConnection(sourceNode, targetNode)) {
      addEdge({ id: `${from}-${to}`, from, to });
      setPendingLinkId(null);
      setActiveTool("select");
      note(sourceNode.kind === "flow" || targetNode.kind === "flow"
        ? "Physical flow connection added; direction controls inflow or outflow"
        : "Connection added");
      return;
    }

    const equivalent = equivalentArrows(nodes, edges, from, to);
    if (equivalent.length) {
      const sourceLabel = sourceNode.kind === "shadow" ? shadowOriginal(sourceNode, nodes)?.label ?? sourceNode.label : sourceNode.label;
      const targetLabel = targetNode?.label ?? targetFlow?.label ?? "the target";
      setDuplicateArrow({ from, to, existingIds: equivalent.map((edge) => edge.id), label: `${sourceLabel} → ${targetLabel}` });
      setPendingLinkId(null);
      setActiveTool("select");
      return;
    }

    // Polarity is optional and set later from the arrow's right-click menu, like a flow's sign.
    addEdge({ id: `${from}-${to}`, from, to });
    setPendingLinkId(null);
    setActiveTool("select");
    note(targetFlow ? "Arrow added to the flow; right-click it to set + or −" : "Arrow added; right-click it to set + or −");
  }

  /** Vensim's three answers: Yes replaces the old arrow (its polarity is not carried over), No keeps both, Cancel draws nothing. */
  function resolveDuplicateArrow(choice: "replace" | "keep" | "cancel") {
    const pending = duplicateArrow;
    setDuplicateArrow(null);
    if (!pending || choice === "cancel") { if (pending) announce("Arrow not drawn"); return; }
    if (choice === "replace") deleteEdges(pending.existingIds);
    addEdge({ id: `${pending.from}-${pending.to}`, from: pending.from, to: pending.to });
    note(choice === "replace" ? "Old arrow removed and new arrow drawn; right-click it to set + or −" : "Second arrow drawn for the same connection");
  }

  function handleNodeSelect(id: string, position?: { x: number; y: number }) {
    const isAssistantErrorNode = (ASSISTANT_FEATURE_ENABLED && studyCondition === "integrated_ai") && assistantErrorNodeIds.includes(id);
    setEditingNodeId("");
    setSelectedId(id);
    setSelectedEdgeId("");
    setEdgeMenu(null);
    if (!assistantPanelIsOpen) {
      setContextPanel("inspector");
      setPanelOpen(false);
    }
    setNodeMenu(null);

    if (isAssistantErrorNode && activeTool !== "link" && activeTool !== "flow") {
      if (!assistantPanelIsOpen) setPanelOpen(true);
      return;
    }

    if (activeTool !== "link" && activeTool !== "flow") {
      // A click opens the element's equation editor straight away; clouds have nothing to edit and just select.
      setNodeMenu(null);
      if (nodes.find((node) => node.id === id)?.kind !== "cloud" && !assistantPanelIsOpen) { setContextPanel("inspector"); setPanelOpen(true); }
      return;
    }

    setNodeMenu(null);
    if (!pendingLinkId) {
      if (activeTool === "flow" && !isFlowConnectionEndpoint(nodes.find((node) => node.id === id))) {
        announce("Start a flow from a stock or cloud");
        return;
      }
      setPendingLinkId(id);
      announce(activeTool === "flow"
        ? `Now choose a stock or cloud to connect from ${nodes.find((node) => node.id === id)?.label ?? "this element"}`
        : `Now choose a second variable to connect to ${nodes.find((node) => node.id === id)?.label ?? "this variable"}`);
      return;
    }
    if (pendingLinkId === id) {
      setPendingLinkId(null);
      announce("Choose two different variables to create a link");
      return;
    }
    const sourceNode = nodes.find((node) => node.id === pendingLinkId);
    const mode = activeTool === "flow" ? "flow" : "link";
    if (mode === "flow" && !isFlowConnectionEndpoint(nodes.find((node) => node.id === id))) {
      announce("A flow must end at a stock or cloud");
      return;
    }
    if (mode === "flow" && !isFlowConnectionEndpoint(sourceNode)) {
      setPendingLinkId(null);
      announce("A flow must start at a stock or cloud");
      return;
    }
    const targetPosition = position ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    createConnection(pendingLinkId, id, { x: targetPosition.x + 16, y: targetPosition.y + 16 }, mode);
  }

  function handleConnect(connection: Connection) {
    const source = connection.source;
    const target = connection.target ? (flowIdFromValve(connection.target) ?? connection.target) : null;
    if (!source || !target || source === target) return;
    const targetElement = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${target}"]`);
    const targetBounds = targetElement?.getBoundingClientRect();
    const x = targetBounds ? targetBounds.right + 16 : window.innerWidth / 2 - 100;
    const y = targetBounds ? targetBounds.top + targetBounds.height / 2 : window.innerHeight / 2 - 70;
    createConnection(source, target, { x, y }, activeTool === "flow" ? "flow" : "link");
  }


  function handleDeleteNodes(requestedIds: string[]) {
    if (!requestedIds.length) return;
    // Deleting a variable deletes its hidden copies too, so none is left showing nothing.
    const nodeIds = [...requestedIds, ...dependentShadowIds(nodes, requestedIds)];
    deleteNodes(nodeIds);
    if (nodeIds.includes(editingNodeId)) setEditingNodeId("");
    if (nodeIds.includes(selectedId)) {
      setSelectedId("");
      if (!assistantPanelIsOpen) setPanelOpen(false);
    }
    setSelectedEdgeId("");
    setEdgeMenu(null);
    setNodeMenu(null);
    if (pendingLinkId && nodeIds.includes(pendingLinkId)) {
      setPendingLinkId(null);
      setActiveTool("select");
    }
    note(`${nodeIds.length} ${nodeIds.length === 1 ? "node" : "nodes"} deleted for everyone in this project`);
  }

  function handleDeleteEdges(edgeIds: string[]) {
    if (!edgeIds.length) return;
    deleteEdges(edgeIds);
    if (edgeMenu && edgeIds.includes(edgeMenu.edgeId)) setEdgeMenu(null);
    if (edgeIds.includes(selectedEdgeId)) setSelectedEdgeId("");
    note(`${edgeIds.length} ${edgeIds.length === 1 ? "arrow" : "arrows"} deleted for everyone in this project`);
  }

  function handleCanvasClick(point: { x: number; y: number }) {
    setEditingNodeId("");
    setSelectedId("");
    if (!assistantPanelIsOpen) setPanelOpen(false);
    setNodeMenu(null);
    setEdgeMenu(null);
    setSelectedEdgeId("");
    if (activeTool !== "add") return;
    const node = createModelNode("variable", snapCanvasPoint(point, { width: 144, height: 64 }));
    addNode(node);
    setSelectedId(node.id);
    setFocusRequest((current) => ({ nodeIds: [node.id], token: (current?.token ?? 0) + 1 }));
    setEditingNodeId(node.id);
    setActiveTool("select");
    note("Variable added for everyone in this project");
  }

  const handleAddNode = useCallback((kind: GraphNode["kind"]) => {
    const bounds = viewportBoundsRef.current?.();
    if (!bounds) return;
    const node = createModelNode(kind, { x: 0, y: 0 });
    Object.assign(node, placeNodeInViewport(node, nodes, bounds));
    addNode(node);
    setSelectedId(node.id);
    setEditingNodeId(kind === "cloud" || kind === "loop" ? "" : node.id);
    // A new loop opens its panel so the label and turning direction can be chosen straight away.
    if (kind === "loop") { setContextPanel("inspector"); setPanelOpen(true); }
    setActiveTool("select");
    setPendingLinkId(null);
    setNodeMenu(null);
    setEdgeMenu(null);
    setSelectedEdgeId("");
    note(`${kind === "loop" ? "Loop" : MODEL_NODE_COPY[kind].label.replace(/^New /, "")} added for everyone in this project`);
  }, [addNode, nodes, note]);

  const handleAddVariable = useCallback(() => handleAddNode("variable"), [handleAddNode]);

  const handleAddShadow = useCallback((target: ShadowTarget) => {
    setShadowPickerOpen(false);
    const bounds = viewportBoundsRef.current?.();
    if (!bounds) return;
    const id = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? `shadow-${crypto.randomUUID()}` : `shadow-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const node = createShadowNode(target, { x: 0, y: 0 }, id);
    Object.assign(node, placeNodeInViewport(node, nodes, bounds));
    addNode(node);
    setSelectedId(node.id);
    setEditingNodeId("");
    setActiveTool("select");
    setPendingLinkId(null);
    setNodeMenu(null);
    setEdgeMenu(null);
    setSelectedEdgeId("");
    note(`Hidden variable <${target.label}> added for everyone in this project; draw an arrow from it`);
  }, [addNode, nodes, note]);

  const handleSelectTool = useCallback(() => {
    setActiveTool("select");
    setPendingLinkId(null);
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
    setActiveTool("select");
    note("Nodes formatted into a tidy layout for everyone in this project");
  }, [announce, edges, formatSessionNodes, nodes, note]);

  const handleUndo = useCallback(() => {
    if (undo()) note("Undid the last change");
  }, [note, undo]);

  const handleRedo = useCallback(() => {
    if (redo()) note("Redid the last change");
  }, [note, redo]);

  useEffect(() => {
    function isTextEntryTarget(target: EventTarget | null) {
      const element = target as HTMLElement | null;
      return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element?.isContentEditable;
    }

    function handleHotkey(event: KeyboardEvent) {
      if (isTextEntryTarget(event.target)) return;

      if (event.key === "Escape") {
        if (synthesim) {
          setSynthesim(null);
          return;
        }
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
        setNodeMenu(null);
        setEdgeMenu(null);
        setSelectedEdgeId("");
        return;
      }

      if (helpOpen || shareOpen || simulationOpen || titleEditing || editingNodeId || nodeMenu || edgeMenu) return;
      if (!event.altKey && (event.metaKey || event.ctrlKey)) {
        if (event.key.toLowerCase() === "z") {
          event.preventDefault();
          if (event.shiftKey) handleRedo();
          else handleUndo();
          return;
        }
        if (event.key.toLowerCase() === "y" && !event.shiftKey) {
          event.preventDefault();
          handleRedo();
          return;
        }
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
  }, [activeTool, edgeMenu, editingNodeId, synthesim, exportModel, handleAddVariable, handleFormatNodes, handleRedo, handleUndo, helpOpen, nodeMenu, openImportPicker, shareOpen, simulationOpen, titleEditing, toggleArrowTool]);

  function openEdgeEditor(edgeId: string, position: { x: number; y: number }, mode: EdgeMenu["mode"] = "edit") {
    const edge = edges.find((item) => item.id === edgeId);
    if (!edge) return;
    if (activeTool === "link" && pendingLinkId && edge.kind === "flow" && mode === "edit") {
      createConnection(pendingLinkId, edge.id, { x: position.x + 16, y: position.y + 16 }, "link");
      return;
    }
    const isAssistantErrorEdge = (ASSISTANT_FEATURE_ENABLED && studyCondition === "integrated_ai") && assistantErrorEdgeIds.includes(edgeId);
    setSelectedId("");
    setSelectedEdgeId(edgeId);
    setNodeMenu(null);
    setPendingLinkId(null);
    setActiveTool("select");
    // A click on a causal arrow only selects it; its sign lives in the right-click menu and its bend on the midpoint circle.
    if (edge.kind !== "flow" && mode === "edit") { setEdgeMenu(null); return; }
    if (isAssistantErrorEdge && edge.kind !== "flow" && !assistantPanelIsOpen) {
      setContextPanel("inspector");
      setPanelOpen(true);
      setEdgeMenu(null);
      return;
    }
    if (!assistantPanelIsOpen) setPanelOpen(false);
    setEdgeMenu({
      edgeId,
      mode,
      x: position.x,
      y: position.y,
    });
  }

  function handleEdgeChange(patch: Partial<Pick<GraphEdge, "kind" | "polarity" | "label" | "units" | "equation" | "connectionStyle" | "curve">>) {
    if (!edgeMenu) return;
    const edge = edges.find((item) => item.id === edgeMenu.edgeId);
    if (!edge) return;
    const isPhysicalConnection = isPhysicalFlowConnection(nodes.find((node) => node.id === edge.from), nodes.find((node) => node.id === edge.to));
    if (isPhysicalConnection && patch.polarity) {
      announce("Flow connections use direction, not polarity");
      return;
    }
    updateEdge(edge.id, patch);
    if (patch.polarity) note(`Arrow polarity changed to ${patch.polarity === "+" ? "positive" : "negative"}`);
    if (patch.label) note(`Flow renamed to ${patch.label}`);
    if (patch.equation !== undefined) note("Flow rate updated");
    if (patch.units !== undefined) note("Flow units updated");
  }

  function handleDeleteEdge(edgeId: string) {
    handleDeleteEdges([edgeId]);
  }

  function handleNodeContextMenu(id: string, position: { x: number; y: number }) {
    setEditingNodeId("");
    setSelectedId(id);
    setSelectedEdgeId("");
    setEdgeMenu(null);
    setPendingLinkId(null);
    setActiveTool("select");
    if (!assistantPanelIsOpen) setPanelOpen(false);
    setNodeMenu({
      nodeId: id,
      x: Math.max(12, Math.min(position.x + 10, window.innerWidth - 230)),
      y: Math.max(12, Math.min(position.y + 10, window.innerHeight - 230)),
    });
  }

  function startInlineNodeEdit(nodeId: string) {
    setSelectedId(nodeId);
    const kind = nodes.find((node) => node.id === nodeId)?.kind;
    // Clouds are unnamed sources/sinks, as in Vensim; there is nothing to edit inline.
    if (kind === "cloud") return;
    // A shadow has no name of its own: double-clicking it selects the original it shows.
    const shadow = nodes.find((node) => node.id === nodeId && node.kind === "shadow");
    if (shadow) {
      const original = nodes.find((node) => node.id === shadow.shadowOf);
      if (!original) { announce(`${shadowDisplayLabel(shadow, nodes)} shows ${shadowOriginal(shadow, nodes)?.kind === "builtin" ? "a built-in, which has no node of its own" : "a variable that is no longer in the model"}`); return; }
      setSelectedId(original.id);
      setFocusRequest((current) => ({ nodeIds: [original.id], token: (current?.token ?? 0) + 1 }));
      announce(`Selected ${original.label}, the original of ${shadowDisplayLabel(shadow, nodes)}`);
      return;
    }
    // A stock opens its equation editor (name, units, INTEG, initial value), like a flow opens its popover.
    if (kind === "stock") { openNodeInspector(nodeId); return; }
    setEditingNodeId(nodeId);
    if (!assistantPanelIsOpen) setPanelOpen(false);
    setNodeMenu(null);
    setEdgeMenu(null);
    setSelectedEdgeId("");
    setPendingLinkId(null);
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
    note(`Renamed to ${nextLabel} for everyone in this project`);
  }

  function openNodeInspector(nodeId: string) {
    setSelectedId(nodeId);
    // Clouds have nothing to inspect: no name, units or equation.
    if (nodes.find((node) => node.id === nodeId)?.kind === "cloud") return;
    setContextPanel("inspector");
    setNodeMenu(null);
    setPanelOpen(true);
  }


  /** Keeps the project's time bounds: on this device always, and in the cloud when the backend accepts them. */
  function persistModelSettings(settings: SimulationSettings) {
    const model = fromSimulationSettings(settings);
    writeLocalModelSettings(sessionId, model);
    if (cloudProject?.canEdit) void configureCloudProject(sessionId, { model_settings: model }).catch(() => { /* pre-migration backend: the device copy still applies */ });
  }

  async function runSimulationWithSettings(settings: SimulationSettings) {
    const graph = cloudProject ? await flushCloud() : { nodes, edges, revision };
    if (!graph) { toast.error("Could not save the model. Resolve the sync error before running a simulation."); return; }
    const result = simulate(graph.nodes, graph.edges, settings);
    setSimulationSettings(result.settings);
    persistModelSettings(result.settings);
    const run = createSimulationRun(result, {}, { modelRevision: graph.revision, nodes: graph.nodes });
    if (cloudProject?.canEdit) void recordStudyEvent(sessionId, "simulation", run.errors.length).catch(() => toast.error("Study run could not be recorded."));
    setSimulationPlaybackFrame({ nodeIds: [], edgeIds: [] });
    setSimulation(run);
    setSimulationRuns([run]);
    setSimulationDiagnostics({ revision: graph.revision, diagnostics: simulationIssueDiagnostics(run.issues) });
    setSimulationOpen(true);
    const stockCount = run.series.filter((series) => series.kind === "stock").length;
    announce(run.errors.length
      ? "Simulation needs attention before it can be trusted"
      : run.mode === "cld"
        ? "CLD replay ready · causal influence can be followed on the canvas"
        : `Simulation complete · ${stockCount} stock${stockCount === 1 ? "" : "s"} projected`);
  }

  async function runSimulationVariant(variation: SimulationVariation) {
    const graph = cloudProject ? await flushCloud() : { nodes, edges, revision };
    if (!graph) { toast.error("Could not save the model. Resolve the sync error before running a simulation."); return; }
    const baseline = simulationRuns[0];
    if (!baseline || !canCompareSimulationRun(baseline, graph.revision, simulationSettings)) {
      toast.error("The model or time settings changed. Run a new baseline before comparing values.");
      return;
    }
    const run = createSimulationRun(simulate(graph.nodes, graph.edges, simulationSettings, variation), variation, { modelRevision: graph.revision, nodes: graph.nodes });
    if (cloudProject?.canEdit) void recordStudyEvent(sessionId, "simulation", run.errors.length).catch(() => toast.error("Study run could not be recorded."));
    setSimulationPlaybackFrame({ nodeIds: [], edgeIds: [] });
    setSimulation(run);
    setSimulationRuns((current) => [current[0], ...current.slice(1).slice(-4), run]);
    setSimulationDiagnostics({ revision: graph.revision, diagnostics: simulationIssueDiagnostics(run.issues) });
    setSimulationOpen(true);
  }

  /** Sensitivity2All on the current model and time bounds; `targetId` defaults to the last choice, then the first stock. */
  async function runSensitivity(targetId?: string) {
    const graph = cloudProject ? await flushCloud() : { nodes, edges, revision };
    if (!graph) { toast.error("Could not save the model. Resolve the sync error before running a simulation."); return; }
    const base = simulate(graph.nodes, graph.edges, simulationSettings);
    const targets = listSensitivityTargets(graph.nodes, graph.edges, base);
    const target = targetId ?? (targets.some((candidate) => candidate.id === sensitivity?.targetId) ? sensitivity!.targetId : targets.find((candidate) => candidate.kind === "stock")?.id ?? targets[0]?.id ?? "");
    const result: SensitivityResult | { errors: string[] } = base.errors.length ? { errors: base.errors } : runSensitivity2All(graph.nodes, graph.edges, simulationSettings, target);
    setSensitivity({ result, targetId: target, modelRevision: graph.revision, settings: simulationSettings });
    if (cloudProject?.canEdit) void recordStudyEvent(sessionId, "simulation", result.errors.length).catch(() => toast.error("Study run could not be recorded."));
    setSimulationOpen(true);
    const ranked = "rows" in result && Array.isArray(result.rows) ? result.rows.length : 0;
    announce(result.errors.length ? "Sensitivity needs attention before it can be trusted" : `Sensitivity complete · ${ranked} constants ranked`);
  }

  function stopSynthesim() {
    if (synthesimFrameRef.current !== null) { window.cancelAnimationFrame(synthesimFrameRef.current); synthesimFrameRef.current = null; }
    setSynthesim(null);
    announce("Live simulation paused; slider values were not saved to the model");
  }

  /** The circle at an arrow's midpoint was dragged (or nudged with the keyboard). */
  const handleEdgeCurveChange = useCallback((edgeId: string, curve: number) => {
    updateEdge(edgeId, { curve: curve === 0 ? undefined : curve });
  }, [updateEdge]);

  /** A slider moved: re-run once per frame with every slider value as an override. */
  const handleSlide = useCallback((id: string, value: number) => {
    setSynthesim((current) => current ? { ...current, overrides: { ...current.overrides, [id]: value } } : current);
  }, []);

  useEffect(() => {
    if (!synthesim) return;
    if (synthesimFrameRef.current !== null) window.cancelAnimationFrame(synthesimFrameRef.current);
    synthesimFrameRef.current = window.requestAnimationFrame(() => {
      synthesimFrameRef.current = null;
      // The model may have gained or lost constants since the last run; sliders follow it.
      const overrides = reconcileOverrides(synthesim.overrides, nodes, edges);
      const result = runSynthesim(nodes, edges, simulationSettings, overrides);
      setSynthesim((current) => {
        if (!current || current.overrides !== synthesim.overrides) return current;
        const ranges = { ...current.ranges };
        for (const [id, value] of Object.entries(overrides)) if (!ranges[id]) ranges[id] = sliderRange(value);
        const same = Object.keys(overrides).length === Object.keys(current.overrides).length && Object.keys(overrides).every((id) => current.overrides[id] === overrides[id]);
        return { overrides: same ? current.overrides : overrides, ranges, result };
      });
    });
    // Re-run whenever a slider or the model itself changes while the mode is on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [synthesim?.overrides, nodes, edges, simulationSettings]);

  // While live, a model edit that breaks the run is reported once, when the error first appears or changes.
  const liveError = synthesim?.result.errors[0] ?? "";
  useEffect(() => {
    if (liveError) toast.error(`Live simulation paused on an error: ${liveError}`);
  }, [liveError]);

  /** Single dispatch point for the header's run buttons. */
  async function startSimulationRun(kind: SimulationRunKind) {
    if (kind === "slider") {
      if (synthesim) { stopSynthesim(); return; }
      const overrides = initialOverrides(nodes, edges);
      // Ranges are fixed from the constants' own values for the whole session, so dragging never moves the goalposts.
      const ranges = Object.fromEntries(Object.entries(overrides).map(([id, value]) => [id, sliderRange(value)]));
      const result = runSynthesim(nodes, edges, simulationSettings, overrides);
      setSynthesim({ overrides, ranges, result });
      setNodeMenu(null);
      setEdgeMenu(null);
      if (!assistantPanelIsOpen) setPanelOpen(false);
      if (!result.errors.length) announce("Live simulation on: drag a slider to re-run the model");
      return;
    }
    if (kind === "sensitivity") {
      // Vensim's Sensitivity2All: a fresh base run, then ±10 % on every constant.
      if (!simulationRuns.length || !canCompareSimulationRun(simulationRuns[0], revision, simulationSettings)) await runSimulationWithSettings(simulationSettings);
      await runSensitivity();
      return;
    }
    if (isSimulating) return;
    setIsSimulating(true);
    simulationTimerRef.current = window.setTimeout(async () => {
      simulationTimerRef.current = null;
      try { await runSimulationWithSettings(simulationSettings); }
      finally { setIsSimulating(false); }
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

  async function changePrivacy(nextPrivacy: SessionPrivacy) {
    if (cloudProject) {
      try { await configureCloudProject(sessionId, { privacy: nextPrivacy }); window.location.reload(); }
      catch (error) { toast.error(error instanceof Error ? error.message : "Privacy could not be saved."); }
      return;
    }
    setPrivacy(nextPrivacy);
    const url = new URL(window.location.href);
    if (nextPrivacy === "shared") url.searchParams.set("access", "shared");
    else url.searchParams.delete("access");
    setShareUrl(url.toString());
    try {
      setLocalSessionPrivacy(sessionId, nextPrivacy);
    } catch {
      // The project remains private in memory if browser storage is unavailable.
    }
    announce(nextPrivacy === "private" ? "Project is private and local" : "Project can be shared with the project link");
  }

  const isSaving = saveState === "saving";
  const [syncErrorOpen, setSyncErrorOpen] = useState(false);
  const [confirmDiscardDraft, setConfirmDiscardDraft] = useState(false);

  function openIssues() {
    setContextPanel("issues");
    setPanelOpen(true);
    setNodeMenu(null);
    setEdgeMenu(null);
  }

  function openAssistant() {
    if ((!ASSISTANT_FEATURE_ENABLED || studyCondition !== "integrated_ai")) return;
    setAssistantOpen(true);
    setPanelOpen(false);
    setNodeMenu(null);
    setEdgeMenu(null);
  }

  function focusDiagnostic(diagnostic: Diagnostic) {
    setHighlight(diagnostic.nodeIds.length || diagnostic.linkIds.length ? { nodeIds: diagnostic.nodeIds, edgeIds: diagnostic.linkIds, source: "issue", revision } : null);
    setSelectedEdgeId(diagnostic.linkIds[0] ?? "");
    setEdgeMenu(null);
    setNodeMenu(null);
    if (diagnostic.nodeIds[0]) {
      setSelectedId(diagnostic.nodeIds[0]);
    } else {
      setSelectedId("");
    }
    announce(diagnostic.nodeIds.length || diagnostic.linkIds.length ? "Issue highlighted on the canvas" : "This issue is not tied to one element");
  }

  const isUtilityPanelOpen = assistantPanelIsOpen || (panelOpen && (effectiveContextPanel !== "inspector" || Boolean(selectedEdge)));

  return (
    <div className={cn("studio-app", isUtilityPanelOpen && "has-utility-panel", assistantPanelIsOpen && "has-assistant-panel")}>
      <Dialog open={Boolean(cloudError) && syncErrorOpen} onOpenChange={open => { setSyncErrorOpen(open); setConfirmDiscardDraft(false); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Changes not synced</DialogTitle><DialogDescription>{syncErrorMessage(cloudError)} Your draft remains on this device. Export it before reloading—the server version does not include your unsaved changes.</DialogDescription></DialogHeader>
          <details className="text-xs text-ink-soft"><summary className="cursor-pointer">Technical details</summary><p className="mt-2 max-h-40 overflow-auto break-words">{cloudError}</p></details>
          {confirmDiscardDraft ? <p role="alert" className="text-sm">Reloading will discard your unsaved changes. Have you exported everything you want to keep?</p> : null}
          <DialogFooter><Button variant="ghost" onClick={() => { setSyncErrorOpen(false); setConfirmDiscardDraft(false); }}>Dismiss</Button><Button variant="secondary" onClick={() => { if (confirmDiscardDraft) window.location.reload(); else setConfirmDiscardDraft(true); }}>{confirmDiscardDraft ? "Confirm discard and reload" : "Reload server version"}</Button><Button onClick={exportModel}>Export draft</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <header className="studio-app-header">
        <div className="studio-header-main">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon" className="studio-editor-menu" aria-label="Open studio menu">
                <Menu aria-hidden="true" size={18} strokeWidth={1.7} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="bottom" aria-label="Studio menu">
              {cloudProject && !cloudProject.canEdit ? <DropdownMenuItem disabled>Read-only admin inspection</DropdownMenuItem> : null}
              <DropdownMenuItem asChild>
                <Link href="/studio" onClick={async (event) => { if (!cloudProject || event.metaKey || event.ctrlKey) return; event.preventDefault(); if (await flushCloud()) router.push("/studio"); else toast.error("Your changes are not synced. Export your draft before leaving."); }}>Back to dashboard</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/" onClick={async (event) => { if (!cloudProject || event.metaKey || event.ctrlKey) return; event.preventDefault(); if (await flushCloud()) router.push("/"); else toast.error("Your changes are not synced. Export your draft before leaving."); }}>Back to landing page</Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={Boolean(cloudProject && !cloudProject.canEdit)} onSelect={() => setModelSettingsOpen(true)}>
                Model settings…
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
              {(ASSISTANT_FEATURE_ENABLED && studyCondition === "integrated_ai") ? (
                <DropdownMenuItem disabled={!traceCount} onSelect={exportGuidanceTrace}>
                  <span>Export assistant trace</span>
                  <DropdownMenuShortcut>{traceCount}</DropdownMenuShortcut>
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!nodes.length && !edges.length} onSelect={() => setClearCanvasOpen(true)}>
                Clear canvas
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className={cn("studio-breadcrumb", titleEditing && "studio-breadcrumb--editing")}>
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
          {cloudError ? <div className="studio-header-status" aria-live="polite"><Button variant="ghost" size="sm" onClick={() => setSyncErrorOpen(true)} aria-label="Changes not synced. View save error and recovery options">Not synced</Button></div> : <div className={cn("studio-header-status", isSaving ? "is-saving" : "is-saved")} aria-live="polite">
            {isSaving ? <LoaderCircle className="studio-save-icon spin-icon" size={12} /> : null}
            <span>{isSaving ? "Saving" : "Saved"}</span>
          </div>}
        </div>
        <div className="studio-header-actions">
          <div className="studio-history-actions" aria-label="Edit history">
            <span className="t-tt-wrap">
              <Button type="button" variant="ghost" size="icon" className="studio-history-button t-tt-trigger" onClick={handleUndo} disabled={!canUndo} aria-label="Undo last change" aria-keyshortcuts="Meta+Z Control+Z" aria-describedby="studio-tooltip-undo" title="Undo last change">
                <Undo2 aria-hidden="true" size={16} strokeWidth={1.7} />
              </Button>
              <span className="t-tt" id="studio-tooltip-undo" role="tooltip"><span>Undo</span><Kbd className="tooltip-kbd">⌘ Z</Kbd></span>
            </span>
            <span className="t-tt-wrap">
              <Button type="button" variant="ghost" size="icon" className="studio-history-button t-tt-trigger" onClick={handleRedo} disabled={!canRedo} aria-label="Redo last change" aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z Meta+Y Control+Y" aria-describedby="studio-tooltip-redo" title="Redo last change">
                <Redo2 aria-hidden="true" size={16} strokeWidth={1.7} />
              </Button>
              <span className="t-tt" id="studio-tooltip-redo" role="tooltip"><span>Redo</span><Kbd className="tooltip-kbd">⇧ ⌘ Z / ⌘ Y</Kbd></span>
            </span>
          </div>
          <PresenceStack members={displayCollaborators(members, user)} />
          {issuesAvailable ? (
            <span className="t-tt-wrap">
              <Button type="button" variant="ghost" size="sm" className={cn("studio-issues-button t-tt-trigger", errorCount > 0 && "has-errors")} onClick={openIssues} aria-label={`Open issues: ${diagnostics.length} ${diagnostics.length === 1 ? "issue" : "issues"}, ${errorCount} ${errorCount === 1 ? "error" : "errors"}`} aria-describedby="studio-tooltip-issues" aria-pressed={panelOpen && effectiveContextPanel === "issues"}>
                <CircleAlert aria-hidden="true" size={15} strokeWidth={1.7} />
                <span>Issues</span>
                <span className="context-count" aria-hidden="true">{diagnostics.length}</span>
              </Button>
              <span className="t-tt" id="studio-tooltip-issues" role="tooltip"><span>{diagnostics.length ? `${errorCount} ${errorCount === 1 ? "error" : "errors"} · ${diagnostics.length - errorCount} ${diagnostics.length - errorCount === 1 ? "note" : "notes"}` : "No open issues"}</span></span>
            </span>
          ) : null}
          {(ASSISTANT_FEATURE_ENABLED && studyCondition === "integrated_ai") ? (
            <span className="t-tt-wrap">
              <Button type="button" variant="ghost" size="sm" className="studio-assistant-button t-tt-trigger" onClick={openAssistant} aria-label="Open assistant" aria-describedby="studio-tooltip-assistant" aria-pressed={assistantPanelIsOpen}>
                <Sparkles aria-hidden="true" size={15} strokeWidth={1.7} />
                <span>Assistant</span>
              </Button>
              <span className="t-tt" id="studio-tooltip-assistant" role="tooltip"><span>Assistant</span></span>
            </span>
          ) : null}
          <span className="t-tt-wrap studio-help-wrap">
            <Button type="button" variant="ghost" size="icon" className="studio-help-button t-tt-trigger" onClick={() => setHelpOpen(true)} aria-label="Keyboard shortcuts" aria-describedby="studio-tooltip-shortcuts" aria-keyshortcuts="?"><CircleHelp aria-hidden="true" size={16} strokeWidth={1.65} /></Button>
            <span className="t-tt" id="studio-tooltip-shortcuts" role="tooltip"><span>Keyboard shortcuts</span><Kbd className="tooltip-kbd">?</Kbd></span>
          </span>
          <Button size="sm" variant="secondary" onClick={openShareDialog}>Share</Button>
          <div className="studio-run-group" role="group" aria-label="Simulation runs">
            {(["simulate", "slider", "sensitivity"] as const).map((kind) => {
              const copy = SIMULATION_RUN_COPY[kind];
              const running = kind === "simulate" && isSimulating;
              const live = kind === "slider" && Boolean(synthesim);
              return (
                <span key={kind} className="t-tt-wrap">
                  <Button type="button" variant={kind === "simulate" || live ? "dark" : "ghost"} size="icon" className={`studio-run-button t-tt-trigger${kind === "simulate" || live ? " studio-run-button--primary" : ""}`} onClick={() => startSimulationRun(kind)} disabled={running} aria-pressed={kind === "slider" ? live : undefined} aria-label={running ? "Running simulation" : live ? "Pause slider simulation" : copy.label} aria-describedby={`studio-tooltip-run-${kind}`}>
                    {running ? <LoaderCircle className="spin-icon" size={15} aria-hidden="true" /> : kind === "simulate" ? <Play aria-hidden="true" size={15} strokeWidth={2} /> : kind === "slider" ? (live ? <Pause aria-hidden="true" size={15} strokeWidth={2} /> : <StepForward aria-hidden="true" size={15} strokeWidth={2} />) : <ChartNoAxesColumn aria-hidden="true" size={15} strokeWidth={2} />}
                  </Button>
                  <span className="t-tt" id={`studio-tooltip-run-${kind}`} role="tooltip"><span>{live ? "Pause slider simulation" : copy.label}</span><span className="tooltip-hint">{live ? "Stops the live re-runs and hides the sliders; the model keeps its own values." : copy.hint}</span></span>
                </span>
              );
            })}
          </div>
          <UserMenu />
        </div>
      </header>

      <p className="sr-only" role="status" aria-live="polite">{liveNote}</p>
      <Input ref={importInputRef} className="studio-file-input" type="file" accept="application/json,.json" onChange={(event) => void handleImportFile(event)} aria-label="Import model JSON file" />

      <main className={cn("studio-stage", isUtilityPanelOpen && "has-utility-panel")} id="main-content">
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
            <Button type="button" variant="ghost" size="sm" className={cn("tool-button t-tt-trigger", activeTool === "link" && "is-active")} onClick={toggleArrowTool} aria-label="Add causal link" aria-pressed={activeTool === "link"} aria-describedby="studio-tooltip-add-edge" aria-keyshortcuts="A"><ArrowUpRight aria-hidden="true" size={19} strokeWidth={1.6} /></Button>
            <span className="t-tt" id="studio-tooltip-add-edge" role="tooltip"><span>Add causal link</span><Kbd className="tooltip-kbd">A</Kbd></span>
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
            <Button type="button" variant="ghost" size="sm" className={cn("tool-button t-tt-trigger", activeTool === "flow" && "is-active")} onClick={toggleFlowTool} aria-label="Connect stocks with a flow" aria-pressed={activeTool === "flow"} aria-describedby="studio-tooltip-add-flow"><ArrowRightLeft aria-hidden="true" size={19} strokeWidth={1.6} /></Button>
            <span className="t-tt" id="studio-tooltip-add-flow" role="tooltip"><span>Connect stocks with a flow</span></span>
          </span>
          <span className="t-tt-wrap">
            <Button type="button" variant="ghost" size="sm" className="tool-button t-tt-trigger" onClick={() => handleAddNode("loop")} aria-label="Add loop" aria-describedby="studio-tooltip-add-loop"><RotateCcw aria-hidden="true" size={19} strokeWidth={1.6} /></Button>
            <span className="t-tt" id="studio-tooltip-add-loop" role="tooltip"><span>Add loop</span></span>
          </span>
          <span className="t-tt-wrap">
            <Button type="button" variant="ghost" size="sm" className={cn("tool-button t-tt-trigger", shadowPickerOpen && "is-active")} onClick={() => setShadowPickerOpen(true)} aria-label="Add hidden variable" aria-haspopup="dialog" aria-describedby="studio-tooltip-add-shadow"><ChevronsLeftRight aria-hidden="true" size={19} strokeWidth={1.6} /></Button>
            <span className="t-tt" id="studio-tooltip-add-shadow" role="tooltip"><span>Add hidden variable</span></span>
          </span>
        </aside>

        <section className="studio-canvas-shell" aria-label="Model editor">
          <GraphCanvas onFlowEditStart={() => { setEdgeMenu(null); setPanelOpen(false); }} onFlowLabelSave={(id, label) => updateEdge(id, { label })} onEdgeCurveChange={handleEdgeCurveChange} synthesim={synthesim ? { overrides: synthesim.overrides, series: synthesim.result.series, onSlide: handleSlide, ranges: synthesim.ranges } : undefined} viewportBoundsRef={viewportBoundsRef} nodes={nodes} edges={edges} selectedId={selectedId} editingNodeId={editingNodeId} selectedEdgeId={selectedEdgeId} onSelect={handleNodeSelect} onNodeDoubleClick={startInlineNodeEdit} onNodeEditCancel={cancelInlineNodeEdit} onNodeLabelSave={saveNodeLabel} onCanvasClick={handleCanvasClick} onNodesMove={moveNodes} onNodeContextMenu={handleNodeContextMenu} onConnect={handleConnect} onEdgeSelect={openEdgeEditor} onEdgeContextMenu={(edgeId, position) => openEdgeEditor(edgeId, position, "context")} onNodesDelete={handleDeleteNodes} onEdgesDelete={handleDeleteEdges} cursors={cursors} onCursorMove={updateCursor} highlightedNodeIds={highlightedNodeIds} highlightedEdgeIds={highlightedEdgeIds} simulationNodeIds={simulationPlaybackFrame.nodeIds} simulationEdgeIds={simulationPlaybackFrame.edgeIds} errorNodeIds={assistantErrorNodeIds} errorEdgeIds={assistantErrorEdgeIds} focusRequest={focusRequest} onSelectedNodePositionChange={handleSelectedNodePositionChange} />
          <div className="canvas-helper">{activeTool === "flow" ? "Flow mode: select a stock or cloud, then another stock or cloud." : activeTool === "link" ? "Causal link mode: select a source and target, then choose its polarity." : "Tip: drag the background to select an area; hold Space and drag to pan."}</div>
        </section>

        {panelOpen && (effectiveContextPanel !== "inspector" || Boolean(inspectableNode) || Boolean(selectedEdge)) ? (
            <ContextPanelShell
              effectiveContextPanel={effectiveContextPanel}
            anchored={effectiveContextPanel === "inspector" && Boolean(inspectableNode)}
            anchor={inspectorAnchor}
            anchorId={inspectableNode?.id}
            onClose={() => setPanelOpen(false)}
          >
            {effectiveContextPanel === "inspector" && inspectableNode ? <InspectorPanel key={inspectableNode.id} node={inspectableNode} errors={errorMessagesByNode.get(inspectableNode.id) ?? []} unitIssues={unitIssuesByElement.get(inspectableNode.id) ?? []} equationIssues={equationIssuesByElement.get(inspectableNode.id) ?? []} unitSuggestion={inspectableNode.kind === "stock" && !inspectableNode.units?.trim() ? suggestStockUnits(inspectableNode, nodes, edges) : null} nodes={nodes} edges={edges} canOfferGuide={(ASSISTANT_FEATURE_ENABLED && studyCondition === "integrated_ai")} onOpenGuide={openAssistant} onUpdateNode={updateNode} onRename={saveNodeLabel} /> : null}
            {effectiveContextPanel === "inspector" && selectedEdge && !inspectableNode ? <EdgeInspectorPanel key={selectedEdge.id} edge={selectedEdge} errors={errorMessagesByEdge.get(selectedEdge.id) ?? []} nodes={nodes} edges={edges} /> : null}
            {effectiveContextPanel === "issues" ? <IssuesPanel diagnostics={diagnostics} onFocus={focusDiagnostic} /> : null}
          </ContextPanelShell>
        ) : null}
        {assistantPanelIsOpen ? (
          <ContextPanelShell effectiveContextPanel="assistant" anchored={false} anchor={null} onClose={() => setAssistantOpen(false)}>
            <AssistantPanel onDeleteChat={deleteChat} thread={guideThread} contextRequest={{ sessionId, condition: studyCondition, trigger: "request", modelRevision: revision, taskStage: "modelling", learnerPrediction, history: workingHistory, ...conversationMemory, nodes, edges, simulationRuns: simulationRuns.slice(-6).map(toSimulationRunSummary) }} historyReady={loadedHistoryKey === `${sessionId}:${studyCondition}`} loading={interventionLoading} compacting={compacting} error={interventionError} onRequest={requestIntervention} nodes={nodes} highlightedNodes={liveHighlight?.source === "guide" ? highlightedNodes : emptyNodes} highlightedEdges={liveHighlight?.source === "guide" ? highlightedEdges : emptyEdges} onFocusHighlight={focusHighlight} onClearHighlight={clearHighlight} onRemoveHighlight={removeHighlight} />
          </ContextPanelShell>
        ) : null}
      </main>

      {nodeMenu ? (
        <NodeDropdownMenu
          node={nodes.find((node) => node.id === nodeMenu.nodeId) ?? null}
          position={{ x: nodeMenu.x, y: nodeMenu.y }}
          onDelete={() => handleDeleteNodes([nodeMenu.nodeId])}
          onClose={() => setNodeMenu(null)}
        />
      ) : null}

      {edgeMenu?.mode === "context" ? (
        <EdgeContextMenu
          key={`context-${edgeMenu.edgeId}`}
          edge={edges.find((edge) => edge.id === edgeMenu.edgeId) ?? null}
          position={{ x: edgeMenu.x, y: edgeMenu.y }}
          isPhysicalConnection={(() => { const edge = edges.find((item) => item.id === edgeMenu.edgeId); return isPhysicalFlowConnection(nodes.find((node) => node.id === edge?.from), nodes.find((node) => node.id === edge?.to)); })()}
          onChange={handleEdgeChange}
          onDelete={() => { handleDeleteEdges([edgeMenu.edgeId]); setEdgeMenu(null); }}
          onClose={() => setEdgeMenu(null)}
        />
      ) : null}
      {edgeMenu?.mode === "edit" ? (
        <EdgeEditPopover
          key={edgeMenu.edgeId}
          edge={edges.find((edge) => edge.id === edgeMenu.edgeId) ?? null}
          position={{ x: edgeMenu.x, y: edgeMenu.y }}
          isPhysicalConnection={(() => {
            const edge = edges.find((item) => item.id === edgeMenu.edgeId);
            return isPhysicalFlowConnection(nodes.find((node) => node.id === edge?.from), nodes.find((node) => node.id === edge?.to));
          })()}
          isFlowConnection={edges.find((edge) => edge.id === edgeMenu.edgeId)?.kind === "flow"}
          timeUnit={modelTimeUnit}
          nodes={nodes}
          edges={edges}
          unitIssues={unitIssuesByElement.get(edgeMenu.edgeId) ?? []}
          equationIssues={equationIssuesByElement.get(edgeMenu.edgeId) ?? []}
          unitSuggestion={(() => { const edge = edges.find((item) => item.id === edgeMenu.edgeId); return edge?.kind === "flow" ? suggestFlowUnits(edge, nodes, modelTimeUnit) : null; })()}
          onChange={handleEdgeChange}
          onDelete={() => handleDeleteEdge(edgeMenu.edgeId)}
          onClose={() => { setEdgeMenu(null); setSelectedEdgeId(""); }}
        />
      ) : null}


      <ShareDialog open={shareOpen} shareUrl={shareUrl} linkCopied={linkCopied} privacy={privacy} onCopy={() => void copySessionLink()} onPrivacyChange={changePrivacy} onClose={() => setShareOpen(false)} />
      {modelSettingsOpen ? <ModelSettingsDialog settings={simulationSettings} inferredTimeUnit={modelTimeUnit} onClose={() => setModelSettingsOpen(false)} onSave={(settings) => {
        setSimulationSettings(settings);
        persistModelSettings(settings);
        setModelSettingsOpen(false);
        note(`Time bounds set to ${settings.initialTime} to ${settings.finalTime} ${settings.timeUnit}s, time step ${settings.timeStep}`);
      }} /> : null}
      <Dialog open={Boolean(duplicateArrow)} onOpenChange={(open) => { if (!open) resolveDuplicateArrow("cancel"); }}>
        <DialogContent aria-describedby="duplicate-arrow-description">
          <DialogHeader>
            <DialogTitle>This connection already exists</DialogTitle>
            <DialogDescription id="duplicate-arrow-description">
              {duplicateArrow?.label} is already drawn{duplicateArrow && duplicateArrow.existingIds.length > 1 ? ` ${duplicateArrow.existingIds.length} times` : ""}, from the variable or one of its hidden copies. Do you want to remove the old arrow?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => resolveDuplicateArrow("cancel")}>Cancel</Button>
            <Button type="button" variant="secondary" onClick={() => resolveDuplicateArrow("keep")}>Keep both</Button>
            <Button type="button" variant="dark" onClick={() => resolveDuplicateArrow("replace")} autoFocus>Remove old arrow</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ShadowVariableDialog open={shadowPickerOpen} targets={shadowTargets(nodes)} onPick={handleAddShadow} onClose={() => setShadowPickerOpen(false)} />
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
      <SimulationPanel key={simulationRuns.at(-1)?.runId ?? "simulation"} result={simulation} runs={simulationRuns} parameters={nodes.filter((node) => node.kind === "variable")} modelNodes={nodes} modelEdges={edges} simulationSettings={simulationSettings} learnerPrediction={learnerPrediction} explanation={simulationExplanation} onPredictionChange={setLearnerPrediction} onExplanationChange={setSimulationExplanation} onRunSimulation={runSimulationWithSettings} open={simulationOpen} onClose={() => { setSimulationOpen(false); setSimulationPlaybackFrame({ nodeIds: [], edgeIds: [] }); }} onPlaybackChange={setSimulationPlaybackFrame} onRunVariant={runSimulationVariant} sensitivity={sensitivity} sensitivityStale={Boolean(sensitivity && (sensitivity.modelRevision !== revision || !sameSimulationSettings(sensitivity.settings, simulationSettings)))} sensitivityDisplay={sensitivityDisplay} onSensitivityDisplayChange={setSensitivityDisplay} sensitivityHideZeros={sensitivityHideZeros} onSensitivityHideZerosChange={setSensitivityHideZeros} onRunSensitivity={runSensitivity} />
      <HotkeysDialog open={helpOpen} onClose={() => setHelpOpen(false)} />

    </div>
  );
}

/** Vensim's Model settings → Time bounds for an existing project; saved values re-seed the Simulate panel and the live mode. */
function ModelSettingsDialog({ settings, inferredTimeUnit, onClose, onSave }: { settings: SimulationSettings; inferredTimeUnit: string; onClose: () => void; onSave: (settings: SimulationSettings) => void }) {
  const [draft, setDraft] = useState<ModelSettingsDraft>(() => toModelSettingsDraft(fromSimulationSettings({ ...settings, timeUnit: settings.timeUnit ?? inferredTimeUnit })));
  const [errors, setErrors] = useState<Partial<Record<ModelSettingsField, string>>>({});
  function update(field: ModelSettingsField, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }));
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateModelSettings(draft);
    if (!validation.ok) { setErrors(validation.errors); return; }
    onSave(toSimulationSettings(validation.settings));
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent aria-describedby="model-settings-description">
        <DialogHeader>
          <DialogTitle>Model settings</DialogTitle>
          <DialogDescription id="model-settings-description">Time bounds for every run of this project. Comparison runs made with the old bounds stay in the results until you run again.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate>
          <TimeBoundsFields draft={draft} errors={errors} onChange={update} />
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="dark">Save settings</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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


function EdgeEditPopover({ edge, position, isPhysicalConnection, isFlowConnection, timeUnit, nodes, edges, unitIssues, equationIssues, unitSuggestion, onChange, onDelete, onClose }: { edge: GraphEdge | null; position: { x: number; y: number }; isPhysicalConnection: boolean; isFlowConnection: boolean; timeUnit: string; nodes: GraphNode[]; edges: GraphEdge[]; unitIssues: string[]; equationIssues: string[]; unitSuggestion: { units: string; from: GraphNode } | null; onChange: (patch: Pick<GraphEdge, "kind" | "polarity" | "label" | "units" | "equation" | "connectionStyle">) => void; onDelete: () => void; onClose: () => void }) {
  const [flowLabel, setFlowLabel] = useState(() => edge?.label ?? "");
  const [flowEquation, setFlowEquation] = useState(() => edge?.equation ?? "");
  // A flow's units are a quantity per unit of time: "rabbit" and "day" make "rabbit/day".
  const [flowQuantity, setFlowQuantity] = useState(() => splitFlowUnits(edge?.units).quantity);
  const [flowTime, setFlowTime] = useState(() => splitFlowUnits(edge?.units).time || (edge?.units?.trim() ? "" : timeUnit));
  const popoverRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState({ left: position.x, top: position.y });
  useLayoutEffect(() => {
    const element = popoverRef.current;
    if (!element) return;
    const place = () => {
      const bounds = element.getBoundingClientRect();
      setPlacement(anchoredPopoverPosition({ x: position.x, y: position.y }, bounds, { width: window.innerWidth, height: window.innerHeight }));
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    window.addEventListener("resize", place);
    return () => { observer.disconnect(); window.removeEventListener("resize", place); };
  }, [position.x, position.y]);

  function commitFlowEquation() {
    const nextEquation = flowEquation.trim();
    setFlowEquation(nextEquation);
    onChange({ equation: nextEquation });
  }

  function commitFlowUnits(parts: { quantity: string; time: string } = { quantity: flowQuantity, time: flowTime }) {
    const nextUnits = joinFlowUnits(parts).slice(0, 40);
    onChange({ units: nextUnits || undefined });
  }

  function applyUnitSuggestion() {
    if (!unitSuggestion) return;
    const parts = splitFlowUnits(unitSuggestion.units);
    setFlowQuantity(parts.quantity);
    setFlowTime(parts.time);
    commitFlowUnits(parts);
  }

  if (!edge) return null;

  return (
    <div ref={popoverRef} className="edge-edit-popover" style={placement} role="dialog" aria-label="Modify arrow" onPointerDown={(event) => event.stopPropagation()} onContextMenu={(event) => event.preventDefault()}>
      <div className="edge-edit-popover-head">
        <div><span className="edge-editor-title">{isFlowConnection ? "Edit flow" : "Edit connection"}</span>{!isFlowConnection ? <strong>{isPhysicalConnection ? "Physical flow connection" : edge.polarity ? `${edge.polarity} polarity` : "No polarity"}</strong> : null}</div>
          <Button type="button" variant="ghost" size="sm" className="popover-close-button" aria-label="Close arrow editor" onClick={onClose}>Close</Button>
      </div>

      {isFlowConnection ? (
        <EquationEditor
          idPrefix={`flow-${edge.id}`}
          nameLabel="Flow name"
          equationLabel="Rate equation"
          equationDetails={<><span>Use an input’s name with underscores, for example <code>deer * actual_death_fraction</code>.</span><span><code>STEP(10, 5)</code> returns 0 before time 5, then 10.</span><span><code>PULSE(5, 1)</code> returns 1 from time 5 for one time unit, and 0 otherwise.</span><span><code>DELAY3(orders, delay)</code> smooths and delays orders through three stages.</span></>}
          name={flowLabel}
          onNameChange={(label) => { setFlowLabel(label); onChange({ label }); }}
          unitsField={<>
            <div className="edge-flow-units" role="group" aria-label="Units">
              <UnitChoice id={`flow-units-${edge.id}`} value={flowQuantity} options={mergeUnitOptions(flowQuantityOptions(edge, nodes), projectQuantityOptions(nodes, edges))} placeholder="e.g. rabbit" ariaLabel="Quantity units" invalid={unitIssues.length > 0} onChange={setFlowQuantity} onCommit={(value) => commitFlowUnits({ quantity: value, time: flowTime })} />
              <span className="edge-flow-units-per" aria-hidden="true">per</span>
              <UnitDropdown id={`flow-units-time-${edge.id}`} value={flowTime} ariaLabel="Time units" options={[...TIME_UNITS, ...(flowTime && !(TIME_UNITS as readonly string[]).includes(flowTime) ? [flowTime] : [])]} onSelect={(value) => { setFlowTime(value); commitFlowUnits({ quantity: flowQuantity, time: value }); }} />
            </div>
            {unitIssues.length ? <p className="edge-edit-error" role="alert">{unitIssues[0]}{unitSuggestion && joinFlowUnits({ quantity: flowQuantity, time: flowTime }) !== unitSuggestion.units ? <> <button type="button" className="edge-edit-link" onClick={applyUnitSuggestion}>Use {unitSuggestion.units}</button></> : null}</p>
              : unitSuggestion && joinFlowUnits({ quantity: flowQuantity, time: flowTime }) !== unitSuggestion.units ? <p className="edge-edit-note">The simulation uses {timeUnit}s. Expected rate: <strong>{unitSuggestion.units}</strong>. <button type="button" className="edge-edit-link" onClick={applyUnitSuggestion}>Use {unitSuggestion.units}</button></p>
              : <p className="edge-edit-note">Amount added or removed per {timeUnit}.</p>}
          </>}
          prefix="="
          equation={flowEquation}
          placeholder="e.g. 10 or orders / delay"
          onEquationChange={setFlowEquation}
          onEquationCommit={commitFlowEquation}
          equationHelp="Press Enter or click outside to save."
          equationIssues={equationIssues}
          causes={flowCauses({ ...edge, equation: flowEquation }, nodes, edges)}
          showCauses={flowCauses({ ...edge, equation: flowEquation }, nodes, edges).length > 0}
        >
          <p className="edge-edit-note">{nodes.find((node) => node.id === edge.from)?.kind === "stock" ? `Removes from ${nodes.find((node) => node.id === edge.from)?.label}` : "Brings material into the model"}{nodes.find((node) => node.id === edge.to)?.kind === "stock" ? ` and adds to ${nodes.find((node) => node.id === edge.to)?.label}.` : "."}</p>
        </EquationEditor>
      ) : isPhysicalConnection ? (
        <p className="edge-edit-note">Direction controls whether the connected stock gains or loses its level. Polarity is for causal arrows.</p>
      ) : (
        <div className="edge-edit-section">
          <span className="edge-edit-section-label">Polarity</span>
          <div className="edge-choice-row">
            <Button type="button" size="sm" variant={edge.polarity === "+" ? "dark" : "secondary"} className="edge-choice-button" aria-pressed={edge.polarity === "+"} onClick={() => onChange({ polarity: "+" })}>+ Positive</Button>
            <Button type="button" size="sm" variant={edge.polarity === "-" ? "dark" : "secondary"} className="edge-choice-button" aria-pressed={edge.polarity === "-"} onClick={() => onChange({ polarity: "-" })}>− Negative</Button>
          </div>
        </div>
      )}


      <Button type="button" variant="ghost" size="sm" className="edge-delete-button" onClick={onDelete}>
        {isFlowConnection ? "Delete flow" : "Delete arrow"}
      </Button>
    </div>
  );
}

/** Right-click menu for an arrow: polarity and connector style live here; the click editor keeps name, units and equation. */
function EdgeContextMenu({ edge, position, isPhysicalConnection, onChange, onDelete, onClose }: { edge: GraphEdge | null; position: { x: number; y: number }; isPhysicalConnection: boolean; onChange: (patch: Pick<GraphEdge, "polarity" | "connectionStyle">) => void; onDelete: () => void; onClose: () => void }) {
  if (!edge) return null;
  const isFlow = edge.kind === "flow";
  const check = (active: boolean) => <span className="edge-menu-check" aria-hidden="true">{active ? "✓" : ""}</span>;
  return (
    <DropdownMenu open onOpenChange={(open) => { if (!open) onClose(); }} modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="node-dropdown-anchor" style={{ left: position.x, top: position.y }} tabIndex={-1} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="bottom" aria-label={`Actions for ${edge.label?.trim() || "arrow"}`}>
        <DropdownMenuLabel>{isFlow ? edge.label?.trim() || "Flow" : "Causal arrow"}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {isPhysicalConnection ? null : <>
          <DropdownMenuLabel className="edge-menu-group">Polarity{isFlow ? " (annotation)" : ""}</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => onChange({ polarity: "+" })} aria-checked={edge.polarity === "+"} role="menuitemradio">{check(edge.polarity === "+")}<span>+ Positive</span></DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onChange({ polarity: "-" })} aria-checked={edge.polarity === "-"} role="menuitemradio">{check(edge.polarity === "-")}<span>− Negative</span></DropdownMenuItem>
          {isFlow ? <DropdownMenuItem onSelect={() => onChange({ polarity: undefined })} aria-checked={!edge.polarity} role="menuitemradio">{check(!edge.polarity)}<span>No sign</span></DropdownMenuItem> : null}
        </>}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="is-danger" onSelect={onDelete}><span>Delete arrow</span><DropdownMenuShortcut>⌫</DropdownMenuShortcut></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Right-click on any node offers only deletion; editing happens through a click (equation editor) and connections through the tools. */
function NodeDropdownMenu({ node, position, onDelete, onClose }: { node: GraphNode | null; position: { x: number; y: number }; onDelete: () => void; onClose: () => void }) {
  if (!node) return null;

  return (
    <DropdownMenu open onOpenChange={(open) => { if (!open) onClose(); }} modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="node-dropdown-anchor" style={{ left: position.x, top: position.y }} tabIndex={-1} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="bottom" aria-label={`Actions for ${node.label}`}>
        <DropdownMenuLabel>{node.kind === "cloud" ? "Cloud (source or sink)" : node.label.replace(/\s+/g, " ")}</DropdownMenuLabel>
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

  let projectId = "project";
  try {
    const pathParts = new URL(shareUrl).pathname.split("/").filter(Boolean);
    projectId = pathParts.at(-1) ?? projectId;
  } catch {
    // Keep the dialog usable while the link is being prepared.
  }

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

function SimulationPanel({ result, runs, parameters, modelNodes, modelEdges, simulationSettings, onRunSimulation, open, onClose, onPlaybackChange, onRunVariant, sensitivity, sensitivityStale, sensitivityDisplay, onSensitivityDisplayChange, sensitivityHideZeros, onSensitivityHideZerosChange, onRunSensitivity }: { result: SimulationResult | null; runs: SimulationRun[]; parameters: GraphNode[]; modelNodes: GraphNode[]; modelEdges: GraphEdge[]; simulationSettings: SimulationSettings; learnerPrediction: string; explanation: string; onPredictionChange: (value: string) => void; onExplanationChange: (value: string) => void; onRunSimulation: (settings: SimulationSettings) => void; open: boolean; onClose: () => void; onPlaybackChange: (frame: SimulationPlaybackFrame) => void; onRunVariant: (variation: SimulationVariation) => void; sensitivity: { result: SensitivityResult | { errors: string[] }; targetId: string } | null; sensitivityStale: boolean; sensitivityDisplay: SensitivityDisplay; onSensitivityDisplayChange: (display: SensitivityDisplay) => void; sensitivityHideZeros: boolean; onSensitivityHideZerosChange: (hide: boolean) => void; onRunSensitivity: (targetId?: string) => void }) {
  const runControls = useMemo(() => listSimulationParameters(modelNodes, modelEdges), [modelNodes, modelEdges]);
  const parameterChoices = useMemo(() => parameters.filter((node) => runControls.parameters.some((parameter) => parameter.id === node.id)), [parameters, runControls.parameters]);
  const [parameterId, setParameterId] = useState(parameterChoices[0]?.id ?? "");
  const [parameterValue, setParameterValue] = useState(() => parameterChoices[0]?.equation?.trim() || parameterChoices[0]?.value?.replace(/,/g, "") || "10");
  const [delayId, setDelayId] = useState(runControls.delays[0]?.id ?? "");
  const [delayValue, setDelayValue] = useState(() => runControls.delays[0] ? String(runControls.delays[0].value) : "1");
  const [startTimeDraft, setStartTimeDraft] = useState(() => String(simulationSettings.initialTime));
  const [endTimeDraft, setEndTimeDraft] = useState(() => String(simulationSettings.finalTime));
  const [timeStepDraft, setTimeStepDraft] = useState(() => String(simulationSettings.timeStep));
  // A project that never chose a time unit starts from the unit its model already uses, not the global default.
  const [timeUnitDraft, setTimeUnitDraft] = useState(simulationSettings.timeUnit ?? inferModelTimeUnit(modelNodes, modelEdges) ?? DEFAULT_MODEL_SETTINGS.timeUnit);
  const [settingsError, setSettingsError] = useState("");
  const [sensitivityTargetId, setSensitivityTargetId] = useState(sensitivity?.targetId ?? "");
  const [playbackIndex, setPlaybackIndex] = useState(0);
  const [isPlaybackPlaying, setIsPlaybackPlaying] = useState(() => Boolean(result && !result.errors.length && result.points.length > 1));
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => {
      setPrefersReducedMotion(mediaQuery.matches);
      if (mediaQuery.matches) {
        setIsPlaybackPlaying(false);
        setPlaybackIndex(Math.max((result?.points.length ?? 1) - 1, 0));
      }
    };
    updatePreference();
    mediaQuery.addEventListener("change", updatePreference);
    return () => mediaQuery.removeEventListener("change", updatePreference);
  }, [result?.points.length]);

  useEffect(() => {
    if (!open || !result) {
      onPlaybackChange({ nodeIds: [], edgeIds: [] });
      return;
    }
    const lastIndex = Math.max((result?.points.length ?? 1) - 1, 0);
    const point = result?.points[Math.min(playbackIndex, lastIndex)];
    onPlaybackChange({ nodeIds: point?.activeNodeIds ?? [], edgeIds: point?.activeEdgeIds ?? [] });
  }, [onPlaybackChange, open, playbackIndex, result]);

  useEffect(() => {
    if (!open || !isPlaybackPlaying || prefersReducedMotion || !result || result.points.length < 2) return;
    const playbackTimer = window.setInterval(() => {
      setPlaybackIndex((current) => {
        const lastIndex = result.points.length - 1;
        if (current >= lastIndex) {
          setIsPlaybackPlaying(false);
          return lastIndex;
        }
        return current + 1;
      });
    }, 90);
    return () => window.clearInterval(playbackTimer);
  }, [open, isPlaybackPlaying, prefersReducedMotion, result]);

  if (!result) return null;
  const simulationResult = result;
  const isCausalLoop = simulationResult.mode === "cld";
  const chartRuns: Array<SimulationResult & { variantLabel: string; runId?: string }> = runs.length ? runs.map((run) => ({ ...run, variantLabel: `${run.variantLabel} · revision ${run.modelRevision}` })) : [{ ...result, variantLabel: "Current run" }];
  const currentRun = runs.at(-1);
  const stockSeries = result.series.filter((series) => series.kind === "stock");
  const primaryStockSeries = stockSeries[0];
  const canCompare = !result.errors.length && !isCausalLoop && stockSeries.length > 0;
  const canAnimate = !result.errors.length && result.points.length > 1;
  const sensitivityTargets = canCompare ? listSensitivityTargets(modelNodes, modelEdges, result) : [];
  const activeSensitivityTargetId = sensitivityTargets.some((target) => target.id === sensitivityTargetId) ? sensitivityTargetId : sensitivityTargets.some((target) => target.id === sensitivity?.targetId) ? sensitivity!.targetId : sensitivityTargets.find((target) => target.kind === "stock")?.id ?? sensitivityTargets[0]?.id ?? "";
  const activeParameterId = parameterChoices.some((parameter) => parameter.id === parameterId) ? parameterId : parameterChoices[0]?.id ?? "";
  const activeParameter = parameterChoices.find((parameter) => parameter.id === activeParameterId);
  const activeDelayId = runControls.delays.some((delay) => delay.id === delayId) ? delayId : runControls.delays[0]?.id ?? "";
  const activeDelay = runControls.delays.find((delay) => delay.id === activeDelayId);
  const formatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  const lastPlaybackIndex = Math.max(result.points.length - 1, 0);
  const activePlaybackIndex = Math.min(playbackIndex, lastPlaybackIndex);
  const activePlaybackPoint = result.points[activePlaybackIndex];
  const activePlaybackValue = primaryStockSeries?.values[activePlaybackIndex];
  const activePlaybackEdge = modelEdges.find((edge) => edge.id === activePlaybackPoint?.activeEdgeIds?.[0]);
  const activePlaybackEdgeLabel = activePlaybackEdge
    ? activePlaybackEdge.label?.trim() || `${modelNodes.find((node) => node.id === activePlaybackEdge.from)?.label ?? "Source"} → ${modelNodes.find((node) => node.id === activePlaybackEdge.to)?.label ?? "Target"}`
    : "Causal link";
  function seekPlayback(index: number) {
    setIsPlaybackPlaying(false);
    setPlaybackIndex(Math.max(0, Math.min(lastPlaybackIndex, index)));
  }

  function startPlayback() {
    if (simulationResult.points.length < 2) return;
    if (prefersReducedMotion) {
      setPlaybackIndex(lastPlaybackIndex);
      return;
    }
    setPlaybackIndex((current) => current >= lastPlaybackIndex ? 0 : current);
    setIsPlaybackPlaying(true);
  }

  function togglePlayback() {
    if (isPlaybackPlaying) setIsPlaybackPlaying(false);
    else startPlayback();
  }

  function replayPlayback() {
    if (simulationResult.points.length < 2) return;
    setPlaybackIndex(0);
    setIsPlaybackPlaying(!prefersReducedMotion);
  }

  function runParameterVariant() {
    const value = Number(parameterValue);
    if (!activeParameterId || !Number.isFinite(value)) return;
    onRunVariant({ parameterId: activeParameterId, parameterValue: value });
  }

  function runDelayVariant() {
    const value = Number(delayValue);
    if (!Number.isFinite(value) || value < 0) return;
    // A named delay parameter is varied in the model; without one, the legacy global flow delay applies.
    onRunVariant(activeDelay ? { delayId: activeDelay.id, delayValue: value } : { globalDelay: value });
  }

  function runWithSettings() {
    const startTime = Number(startTimeDraft);
    const endTime = Number(endTimeDraft);
    const timeStep = Number(timeStepDraft);
    // Results are always saved every TIME STEP (SAVEPER = TIME STEP).
    const savePer = timeStep;
    if (!Number.isFinite(startTime)) {
      setSettingsError("Initial time must be a valid number.");
      return;
    }
    if (!Number.isFinite(endTime) || endTime <= startTime) {
      setSettingsError("Final time must be greater than the initial time.");
      return;
    }
    const duration = endTime - startTime;
    if (!Number.isFinite(timeStep) || timeStep <= 0 || timeStep > duration) {
      setSettingsError("Time step must be greater than zero and no longer than the simulation window.");
      return;
    }
    if (Math.abs(Math.round(duration / timeStep) - duration / timeStep) > 1e-9) {
      setSettingsError(`Final time − initial time must be a whole multiple of the time step (${timeStep}).`);
      return;
    }
    if (Math.round(duration / savePer) + 1 > MAX_SAVED_POINTS) {
      setSettingsError(`Use a larger time step so the run keeps at most ${MAX_SAVED_POINTS.toLocaleString("en-US")} points.`);
      return;
    }
    const validation = normalizeSettings({ initialTime: startTime, finalTime: endTime, timeStep, savePer });
    if (validation.issues.length) {
      setSettingsError(validation.issues[0].message);
      return;
    }
    setSettingsError("");
    onRunSimulation({ initialTime: startTime, finalTime: endTime, timeStep, savePer, timeUnit: timeUnitDraft });
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <DialogContent className="simulation-dialog-content" aria-describedby="simulation-dialog-description">
        <aside className="simulation-panel is-open" aria-label="Simulation">
          <div className="simulation-panel-head">
            <div>
              <span className="eyebrow">{isCausalLoop ? "CLD replay" : "Simulation"} · {formatter.format(result.duration)} time units</span>
              <DialogTitle>{result.errors.length ? "Simulation needs a fix" : isCausalLoop ? "Follow the causal loop" : "Simulation results"}</DialogTitle>
              <DialogDescription id="simulation-dialog-description" className="simulation-panel-intro">{isCausalLoop ? "Replay signed causal influence one link at a time. A CLD is qualitative, so this does not forecast numeric levels." : "Run the current model, then compare one change at a time."}</DialogDescription>
            </div>
            <Button type="button" variant="ghost" size="sm" className="modal-close-button" aria-label="Close simulation" onClick={onClose}>Close</Button>
          </div>

          {result.errors.length ? (
        <div className="simulation-message simulation-message--error" role="alert">
          <strong>Simulation needs a fix</strong>
          <span>Fix these items, then run Simulate again.</span>
          {result.errors.map((error) => <span key={error}>{error}</span>)}
        </div>
          ) : null}
          {result.warnings.length ? (
        <SimulationSection title={`Model notes (${result.warnings.length})`}>
          {result.warnings.map((warning, index) => <p className="simulation-control-note" key={`${index}:${warning}`}>{warning}</p>)}
        </SimulationSection>
          ) : null}

          <SimulationSection title="Simulation settings"><div className="simulation-settings">
            <div className="simulation-variation-heading"><span className="eyebrow">Model settings · time bounds</span><span>Up to {MAX_INTEGRATION_STEPS.toLocaleString("en-US")} steps</span></div>
            <p className="simulation-section-copy">Set the {isCausalLoop ? "replay window and interval" : "simulation window and update interval"} before you run. Comparisons use these same settings.</p>
            <div className="simulation-settings-grid">
              <div className="simulation-settings-field">
                <label htmlFor="simulation-start-time">Initial time</label>
                <Input id="simulation-start-time" type="number" step="1" inputMode="decimal" value={startTimeDraft} onChange={(event) => setStartTimeDraft(event.target.value)} aria-describedby="simulation-settings-help" />
              </div>
              <div className="simulation-settings-field">
                <label htmlFor="simulation-end-time">Final time</label>
                <Input id="simulation-end-time" type="number" step="1" inputMode="decimal" value={endTimeDraft} onChange={(event) => setEndTimeDraft(event.target.value)} aria-describedby="simulation-settings-help" />
              </div>
              <div className="simulation-settings-field">
                <label htmlFor="simulation-time-step">Time step</label>
                <select id="simulation-time-step" className="h-10 rounded-lg border border-mist bg-white px-3 text-sm" value={timeStepDraft} onChange={(event) => setTimeStepDraft(event.target.value)} aria-describedby="simulation-settings-help">
                  {[...TIME_STEP_OPTIONS.map(String), ...(TIME_STEP_OPTIONS.some((option) => String(option) === timeStepDraft) ? [] : [timeStepDraft])].map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </div>
              <Button type="button" size="sm" variant="dark" className="simulation-settings-button" onClick={runWithSettings}>{isCausalLoop ? "Run replay" : "Run simulation"}</Button>
            </div>
            <div className="simulation-settings-field">
              <label htmlFor="simulation-time-unit">Time unit</label>
              <select id="simulation-time-unit" className="h-10 rounded-lg border border-mist bg-white px-3 text-sm" value={timeUnitDraft} onChange={(event) => setTimeUnitDraft(event.target.value)}>
                {TIME_UNITS.map((unit) => <option key={unit} value={unit}>{unit.charAt(0).toUpperCase() + unit.slice(1)}</option>)}
              </select>
            </div>
            <label className="simulation-settings-checkbox">
              <input type="checkbox" checked readOnly disabled aria-describedby="simulation-saveper-help" />
              <span>Save results every TIME STEP</span>
              <span className="simulation-settings-help" id="simulation-saveper-help">SAVEPER always equals TIME STEP, so every integration step appears in the results.</span>
            </label>
            {settingsError ? <p className="simulation-settings-error" id="simulation-settings-help" role="alert">{settingsError}</p> : <p className="simulation-settings-help" id="simulation-settings-help">The current run covers {formatter.format(result.points[0]?.time ?? 0)} to {formatter.format(result.points.at(-1)?.time ?? result.duration)} with a Δt of {formatter.format(result.timeStep)}.{isCausalLoop ? " This controls the replay pace." : " Integration method: Euler."}</p>}
          </div></SimulationSection>

          {canCompare ? <SimulationSection title="Compare runs"><div className="simulation-variation-panel">
        <div className="simulation-variation-heading"><span className="eyebrow">Explore changes</span><span>{chartRuns.length} {chartRuns.length === 1 ? "run" : "runs"}</span></div>
        <p className="simulation-section-copy">Change one input at a time to see how the stock level responds.</p>
        <div className="simulation-variation-row">
          <div className="simulation-variation-control">
            <label htmlFor="simulation-parameter">Variable to test</label>
            <select id="simulation-parameter" className="simulation-select" value={activeParameterId} onChange={(event) => { setParameterId(event.target.value); const next = parameterChoices.find((parameter) => parameter.id === event.target.value); if (next) setParameterValue(next.equation?.trim() || next.value?.replace(/,/g, "") || ""); }} disabled={!canCompare || !parameterChoices.length}>
              {parameterChoices.length ? parameterChoices.map((parameter) => <option key={parameter.id} value={parameter.id}>{parameter.label}{parameter.units ? ` · ${parameter.units}` : ""}</option>) : <option value="">No variables available</option>}
            </select>
          </div>
          <div className="simulation-variation-control simulation-variation-control--compact">
            <label htmlFor="simulation-parameter-value">Test value{activeParameter?.units ? ` (${activeParameter.units})` : ""}</label>
            <Input id="simulation-parameter-value" inputMode="decimal" value={parameterValue} onChange={(event) => setParameterValue(event.target.value)} aria-label="Parameter value" />
            <Button type="button" size="sm" variant="dark" onClick={runParameterVariant} disabled={!canCompare || !activeParameterId || !parameterValue.trim()}>Run comparison</Button>
          </div>
        </div>
        {runControls.delays.length ? <>
        <div className="simulation-variation-row">
          <div className="simulation-variation-control">
            <label htmlFor="simulation-delay">Delay to test</label>
            <select id="simulation-delay" className="simulation-select" value={activeDelayId} onChange={(event) => { setDelayId(event.target.value); const next = runControls.delays.find((delay) => delay.id === event.target.value); if (next) setDelayValue(String(next.value)); }} disabled={!canCompare}>
              {runControls.delays.map((delay) => <option key={delay.id} value={delay.id}>{delay.label}{delay.units ? ` · ${delay.units}` : ""}</option>)}
            </select>
          </div>
          <div className="simulation-variation-control simulation-variation-control--compact">
            <label htmlFor="simulation-delay-value">Delay value{activeDelay?.units ? ` (${activeDelay.units})` : ""}</label>
            <Input id="simulation-delay-value" inputMode="decimal" value={delayValue} onChange={(event) => setDelayValue(event.target.value)} aria-label="Delay value" />
            <Button type="button" size="sm" variant="dark" onClick={runDelayVariant} disabled={!canCompare || !delayValue.trim()}>Run delay test</Button>
          </div>
        </div>
        <p className="simulation-control-note">Changes the delay time the model uses{activeDelay ? ` (currently ${formatter.format(activeDelay.value)}${activeDelay.units ? ` ${activeDelay.units}` : ""})` : ""}. Try a shorter and a longer value and compare the overlay.</p>
        </> : <>
        <div className="simulation-variation-row simulation-variation-row--delay">
          <div className="simulation-variation-control"><label id="simulation-delay-label">Global flow delay</label><div className="simulation-option-list" role="group" aria-labelledby="simulation-delay-label">{["1", "3", "5"].map((value) => <Button key={value} type="button" size="sm" variant={delayValue === value ? "dark" : "secondary"} aria-pressed={delayValue === value} onClick={() => setDelayValue(value)} disabled={!canCompare}>{value} {value === "1" ? "unit" : "units"}</Button>)}</div></div>
          <Button type="button" size="sm" variant="dark" onClick={runDelayVariant} disabled={!canCompare}>Run delay test</Button>
        </div>
        <p className="simulation-control-note">Postpones all flow effects by the selected time units. Add a delay parameter (for example “Delivery delay” used by DELAY3) to vary a delay inside the model instead.</p>
        </>}
          </div></SimulationSection> : null}

          {canCompare ? <SimulationSection title="Sensitivity analysis"><div className="simulation-variation-panel" id="simulation-sensitivity">
        <div className="simulation-variation-heading"><span className="eyebrow">Sensitivity2All</span><span>{sensitivity && "rows" in sensitivity.result ? `${sensitivity.result.rows.length} constants` : "±10 % on every constant"}</span></div>
        <p className="simulation-section-copy">Finds the constants with the most impact on one variable: each is nudged −10 % and +10 %, the model is re-run, and the runs are compared with the base run.</p>
        <div className="simulation-variation-row">
          <div className="simulation-variation-control">
            <label htmlFor="simulation-sensitivity-target">Variable of interest</label>
            <select id="simulation-sensitivity-target" className="simulation-select" value={activeSensitivityTargetId} onChange={(event) => setSensitivityTargetId(event.target.value)} disabled={!sensitivityTargets.length}>
              {sensitivityTargets.length ? sensitivityTargets.map((target) => <option key={target.id} value={target.id}>{target.label}{target.units ? ` · ${target.units}` : ""}</option>) : <option value="">No variables available</option>}
            </select>
          </div>
          <div className="simulation-variation-control">
            <label htmlFor="simulation-sensitivity-display">Display</label>
            <select id="simulation-sensitivity-display" className="simulation-select" value={sensitivityDisplay} onChange={(event) => onSensitivityDisplayChange(event.target.value as SensitivityDisplay)}>
              {SENSITIVITY_DISPLAYS.map((display) => <option key={display.id} value={display.id}>{display.label}</option>)}
            </select>
          </div>
        </div>
        <div className="simulation-variation-row simulation-variation-row--delay">
          <div className="sensitivity-actions">
            <label><input type="checkbox" checked={sensitivityHideZeros} onChange={(event) => onSensitivityHideZerosChange(event.target.checked)} /> Hide zeros</label>
          </div>
          <Button type="button" size="sm" variant="dark" onClick={() => onRunSensitivity(activeSensitivityTargetId)} disabled={!activeSensitivityTargetId}>{sensitivity ? "Run again" : "Run sensitivity"}</Button>
        </div>
        {sensitivity ? (
          "rows" in sensitivity.result ? <>
            {sensitivityStale ? <p className="simulation-control-note" role="status">The model or time settings changed since this tornado was computed. Run again to refresh it.</p> : null}
            <SensitivityTornado result={sensitivity.result} display={sensitivityDisplay} hideZeros={sensitivityHideZeros} />
          </> : <p className="simulation-settings-error" role="alert">{sensitivity.result.errors[0]}</p>
        ) : <p className="simulation-control-note">Press the sensitivity button in the header, or Run sensitivity here, to build the tornado graph.</p>}
          </div></SimulationSection> : null}


          {canCompare || (isCausalLoop && canAnimate) ? (
        <>
          {canCompare ? <SimulationSection title="Results and export">
          <div className="simulation-results-heading"><span className="eyebrow">Results</span><span>Stock level over time{primaryStockSeries?.units ? ` · ${primaryStockSeries.units}` : ""}</span></div>
          <div className="simulation-stats">
            <div><span>Starting level{primaryStockSeries?.units ? ` (${primaryStockSeries.units})` : ""}</span><strong>{formatter.format(result.initialUsers)}</strong></div>
            <div><span>Final level{primaryStockSeries?.units ? ` (${primaryStockSeries.units})` : ""}</span><strong>{formatter.format(result.finalUsers)}</strong></div>
            <div><span>Change{primaryStockSeries?.units ? ` (${primaryStockSeries.units})` : ""}</span><strong className={result.netChange >= 0 ? "stat-positive" : "stat-negative"}>{result.netChange >= 0 ? "+" : ""}{formatter.format(result.netChange)}</strong></div>
            {currentRun ? <>
              <div><span>Lowest · time</span><strong>{formatter.format(currentRun.summaryMetrics.min)} · {formatter.format(currentRun.summaryMetrics.minTime)}</strong></div>
              <div><span>Highest · time</span><strong>{formatter.format(currentRun.summaryMetrics.max)} · {formatter.format(currentRun.summaryMetrics.peakTime)}</strong></div>
              <div><span>Peak above final sample</span><strong>{currentRun.summaryMetrics.overshoot > 0 ? formatter.format(currentRun.summaryMetrics.overshoot) : "None"}{currentRun.summaryMetrics.oscillating ? " · oscillation detected" : ""}</strong></div>
            </> : null}
          </div>
          <p className="simulation-control-note">The final sample is not necessarily a settled level. Peaks and oscillation are measured from saved samples.</p>
          <Button type="button" size="sm" variant="secondary" onClick={() => downloadJson("simulation-runs.json", createSimulationRunExport(runs))} disabled={!runs.length}>Export simulation runs</Button>
          </SimulationSection> : null}
          <SimulationSection title={isCausalLoop ? "Replay controls" : "Playback controls"}><div className="simulation-playback" aria-label="Simulation playback">
            <div className="simulation-playback-head">
              <div>
                <span className="eyebrow">{isCausalLoop ? "Watch the replay" : "Watch the run"}</span>
                <strong>{activePlaybackPoint ? `Time ${formatter.format(activePlaybackPoint.time)}` : "Ready"}</strong>
              </div>
              <div className="simulation-playback-actions">
                <Button type="button" size="sm" variant="dark" onClick={togglePlayback} disabled={result.points.length < 2} aria-pressed={isPlaybackPlaying} aria-label={isPlaybackPlaying ? "Pause simulation animation" : "Play simulation animation"}>
                  {isPlaybackPlaying ? <Pause aria-hidden="true" size={13} /> : <Play aria-hidden="true" size={13} />}
                  {isPlaybackPlaying ? "Pause" : "Play animation"}
                </Button>
                <Button type="button" size="icon" variant="secondary" className="simulation-playback-icon-button" onClick={replayPlayback} disabled={result.points.length < 2} aria-label="Restart simulation animation">
                  <RotateCcw aria-hidden="true" size={14} />
                </Button>
              </div>
            </div>
            <input className="simulation-playback-slider" type="range" min={0} max={lastPlaybackIndex} step={1} value={activePlaybackIndex} onChange={(event) => seekPlayback(Number(event.target.value))} aria-label="Simulation time" aria-valuetext={`Time ${formatter.format(activePlaybackPoint?.time ?? 0)}, step ${activePlaybackIndex} of ${lastPlaybackIndex}`} />
            <div className="simulation-seek-controls">
              <Button type="button" size="sm" variant="secondary" onClick={() => seekPlayback(activePlaybackIndex - 1)} disabled={activePlaybackIndex === 0} aria-label="Previous simulation step">←</Button>
              <div className="simulation-seek-time">
                <label htmlFor="simulation-seek-time">Go to time</label>
                <Input key={activePlaybackIndex} id="simulation-seek-time" type="number" min={result.points[0]?.time ?? 0} max={result.points.at(-1)?.time ?? 0} step={result.timeStep} defaultValue={activePlaybackPoint?.time ?? 0} onFocus={() => setIsPlaybackPlaying(false)} onBlur={(event) => {
                  const value = event.target.valueAsNumber;
                  if (Number.isFinite(value)) seekPlayback(playbackIndexAtTime(result.points, value));
                  event.target.value = String(result.points[Number.isFinite(value) ? playbackIndexAtTime(result.points, value) : activePlaybackIndex]?.time ?? 0);
                }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} aria-label="Go to simulation time" />
              </div>
              <Button type="button" size="sm" variant="secondary" onClick={() => seekPlayback(activePlaybackIndex + 1)} disabled={activePlaybackIndex === lastPlaybackIndex} aria-label="Next simulation step">→</Button>
            </div>
            <div className="simulation-playback-status"><span>{isCausalLoop ? `Influence: ${activePlaybackEdgeLabel} · ${activePlaybackPoint?.activeNodeIds?.length ?? 0} elements` : activePlaybackValue === undefined ? "No stock value" : `Stock ${formatter.format(activePlaybackValue)}${primaryStockSeries?.units ? ` ${primaryStockSeries.units}` : ""}`}</span><span>{activePlaybackIndex + 1} / {result.points.length} steps</span></div>
          </div></SimulationSection>
          {canCompare ? <>
          <SimulationChart runs={chartRuns} playbackTime={activePlaybackPoint?.time ?? result.points.at(-1)?.time ?? 0} />
          {result.series.some((series) => series.kind === "flow") ? <div className="simulation-flow-summary"><span className="simulation-flow-summary-label">Rates at end</span>{result.series.filter((series) => series.kind === "flow").map((series) => <span key={series.id}><strong>{series.label}</strong> {formatter.format(series.values.at(-1) ?? 0)}{series.units ? ` ${series.units}` : ""}</span>)}</div> : null}
          </> : <div className="simulation-cld-replay-card" role="status"><strong>Qualitative causal replay</strong><span>The active link is highlighted on the canvas. Positive links move the target in the same direction as the source; negative links move it in the opposite direction.</span></div>}
          </>
          ) : <p className="simulation-empty">The animation will appear here after the model passes its checks.</p>}
          <p className="simulation-note">{isCausalLoop ? "CLD replay is qualitative: polarity explains direction of influence, while loop structure suggests possible behaviour rather than forecasting it." : `Each step uses Euler integration (Δt ${formatter.format(result.timeStep)}). A flow into a stock adds; a flow out subtracts.`}</p>
        </aside>
      </DialogContent>
    </Dialog>
  );
}

function PresenceStack({ members }: { members: Collaborator[] }) {
  const rootRef = useRef<HTMLDivElement>(null);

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

  if (!members.length) return null;

  return (
    <div className="connected-people" aria-label={`${members.length} connected ${members.length === 1 ? "person" : "people"}`}>
      <span className="connected-people-copy"><span>Connected</span><strong>{members.length}</strong></span>
      <div className="t-avatar-group connected-people-stack" ref={rootRef} onMouseLeave={() => setShifts(null, "out")}>
        {members.map((member, index) => (
          <span
            className={`t-avatar presence-avatar${member.isSelf ? " presence-avatar--self" : ""}`}
            key={member.id}
            style={{ backgroundColor: member.color, color: getPresenceTextColor(member.color) }}
            onMouseEnter={() => setShifts(index, "in")}
            role="img"
            tabIndex={0}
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

function ContextPanelShell({ effectiveContextPanel, anchored, anchor, anchorId, onClose, children }: { effectiveContextPanel: ContextPanel; anchored: boolean; anchor: NodeScreenRect | null; anchorId?: string; onClose: () => void; children: ReactNode }) {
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

  const panelTitle = effectiveContextPanel === "assistant" ? "Assistant" : effectiveContextPanel === "issues" ? "Issues" : "Inspector";

  return (
    <aside
      ref={panelRef}
      className={cn("studio-context t-panel-slide is-open", anchored ? "studio-context--anchored" : "studio-context--utility", effectiveContextPanel === "assistant" && "studio-context--assistant")}
      data-placement={layout.placement}
      data-panel={effectiveContextPanel}
      style={anchored ? layout.style : undefined}
      aria-label={`${panelTitle} panel`}
    >
      <div className="studio-context-header">
        <div className={cn("context-panel-heading", effectiveContextPanel === "assistant" && "context-panel-heading--assistant")}>
          {effectiveContextPanel === "assistant" ? <Sparkles className="context-panel-heading-icon" aria-hidden="true" size={17} strokeWidth={1.8} /> : null}
          <strong>{panelTitle}</strong>
        </div>
        <Button type="button" variant="ghost" size={effectiveContextPanel === "inspector" ? "sm" : "icon"} className="context-close-button" aria-label={`Close ${panelTitle.toLowerCase()} panel`} onClick={onClose}>{effectiveContextPanel === "inspector" ? "Close" : <X aria-hidden="true" size={17} strokeWidth={1.7} />}</Button>
      </div>
      <div className="context-body" data-panel={effectiveContextPanel}>{children}</div>
    </aside>
  );
}

function UnitDropdown({ id, value, options, ariaLabel, invalid, describedBy, onSelect, onOther }: { id: string; value: string; options: string[]; ariaLabel: string; invalid?: boolean; describedBy?: string; onSelect: (value: string) => void; onOther?: () => void }) {
  const movingToInput = useRef(false);
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button id={id} type="button" variant="secondary" size="sm" className="unit-dropdown-trigger" aria-label={`${ariaLabel}: ${value || "Choose units"}`} aria-invalid={invalid} aria-describedby={describedBy}>
        <span className="truncate">{value || "Choose units…"}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="unit-dropdown-content" aria-label={ariaLabel} onCloseAutoFocus={(event) => { if (movingToInput.current) event.preventDefault(); }}>
      <DropdownMenuRadioGroup value={value.trim()} onValueChange={onSelect}>
        {options.map((option) => <DropdownMenuRadioItem key={option} value={option}>{option}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
      {onOther ? <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => { movingToInput.current = true; onOther(); }}>Other…</DropdownMenuItem></> : null}
    </DropdownMenuContent>
  </DropdownMenu>;
}

/**
 * Units picker: when the connected element already has units they are offered
 * in a dropdown (with "Other…" for a custom value); otherwise a plain input.
 */
function UnitChoice({ id, value, options, placeholder, ariaLabel, invalid, describedBy, onChange, onCommit }: { id: string; value: string; options: string[]; placeholder?: string; ariaLabel: string; invalid?: boolean; describedBy?: string; onChange: (value: string) => void; onCommit: (value: string) => void }) {
  const [custom, setCustom] = useState(() => Boolean(value.trim()) && !options.includes(value.trim()));
  const showSelect = options.length > 0 && !custom;
  if (showSelect) {
    return (
      <UnitDropdown id={id} value={options.includes(value.trim()) ? value.trim() : ""} options={options} ariaLabel={ariaLabel} invalid={invalid} describedBy={describedBy} onSelect={(value) => { onChange(value); onCommit(value); }} onOther={() => { setCustom(true); onChange(""); }} />
    );
  }
  return (
    <div className="unit-choice-custom">
      <Input id={id} value={value} maxLength={30} placeholder={placeholder} aria-label={ariaLabel} aria-invalid={invalid} aria-describedby={describedBy} autoFocus={custom && options.length > 0} onChange={(event) => onChange(event.target.value)} onBlur={() => onCommit(value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} />
      {options.length ? <button type="button" className="edge-edit-link" onClick={() => { setCustom(false); onChange(options[0]); onCommit(options[0]); }}>Use {options[0]}</button> : null}
    </div>
  );
}

/** Vensim-style equation editor chrome: name and units rows, an "=" equation block and a Causes column. */
function EquationEditor({ idPrefix, name, nameLabel = "Variable name", hideName = false, equationLabel, equationDetails, onNameChange, unitsField, prefix, equation, placeholder, onEquationChange, onEquationCommit, equationHelp, equationIssues = [], causes, showCauses = true, children }: { idPrefix: string; name: string; nameLabel?: string; hideName?: boolean; equationLabel?: string; equationDetails?: ReactNode; onNameChange: (label: string) => void; unitsField: ReactNode; prefix: string; equation: string; placeholder?: string; onEquationChange: (value: string) => void; onEquationCommit: () => void; equationHelp?: ReactNode; equationIssues?: string[]; causes: Cause[]; showCauses?: boolean; children?: ReactNode }) {
  const [nameDraft, setNameDraft] = useState(name);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpDismissed, setHelpDismissed] = useState(false);
  const equationRef = useRef<HTMLTextAreaElement>(null);
  const roleLabel: Record<Cause["role"], string> = { self: "this variable", stock: "this stock", inflow: "inflow", outflow: "outflow", input: "connected input", reference: "", unknown: "not in the model" };

  /** Inserts the cause's identifier (underscore form) at the caret, padded with spaces where needed. */
  function insertCause(cause: Cause) {
    const identifier = normalizeIdentifier(cause.label) || normalizeIdentifier(cause.id ?? "");
    if (!identifier) return;
    const field = equationRef.current;
    // Read the live field: clicking a cause blurs the textarea first, and that blur may have just committed a trimmed value.
    const current = field?.value ?? equation;
    const start = field?.selectionStart ?? current.length;
    const end = field?.selectionEnd ?? current.length;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const text = `${before && !/[\s(]$/.test(before) ? " " : ""}${identifier}${after && !/^[\s)]/.test(after) ? " " : ""}`;
    const next = before + text + after;
    onEquationChange(next);
    requestAnimationFrame(() => { if (!field) return; field.focus(); const caret = before.length + text.length; field.setSelectionRange(caret, caret); });
  }
  return (
    <div className="equation-editor">
      {!hideName ? <div className="equation-editor-row">
        <label htmlFor={`${idPrefix}-name`}>{nameLabel}</label>
        <Input id={`${idPrefix}-name`} value={nameDraft} maxLength={80} onChange={(event) => setNameDraft(event.target.value)} onBlur={() => { const next = nameDraft.trim(); if (next && next !== name) onNameChange(next); else setNameDraft(name); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} />
      </div> : null}
      <div className="equation-editor-row">
        <span className="equation-editor-row-label">Units</span>
        <div>{unitsField}</div>
      </div>
      <div className={cn("equation-editor-body", !showCauses && "equation-editor-body--single")}>
        <div className="equation-editor-main">
          <div className="equation-editor-heading">
            <label className={equationLabel ? "equation-editor-label" : "equation-editor-prefix"} htmlFor={`${idPrefix}-equation`}>{equationLabel ?? prefix}</label>
            {equationDetails ? <span className="t-tt-wrap equation-help-tooltip" data-open={helpOpen} data-dismissed={helpDismissed} onMouseLeave={() => setHelpDismissed(false)} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setHelpOpen(false); setHelpDismissed(true); } }}>
              <Button type="button" variant="ghost" size="icon" className="t-tt-trigger equation-help-button" aria-label="Equation syntax and examples" aria-describedby={`${idPrefix}-examples`} aria-expanded={helpOpen} onClick={() => { setHelpOpen(!helpOpen); setHelpDismissed(helpOpen); }} onBlur={() => { setHelpOpen(false); setHelpDismissed(false); }}><CircleHelp size={15} aria-hidden="true" /></Button>
              <span className="t-tt" id={`${idPrefix}-examples`} role="tooltip">{equationDetails}</span>
            </span> : null}
          </div>
          <Textarea ref={equationRef} id={`${idPrefix}-equation`} className="equation-editor-input" value={equation} placeholder={placeholder} rows={3} spellCheck={false} onChange={(event) => onEquationChange(event.target.value)} onBlur={onEquationCommit} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.blur(); } }} aria-describedby={`${idPrefix}-equation-help`} />
          {!equationLabel && prefix.endsWith("(") ? <span className="equation-editor-suffix" aria-hidden="true">)</span> : null}
          {equationIssues.length ? <p className="inspector-field-error" role="alert">{equationIssues[0]}</p> : null}
          <div id={`${idPrefix}-equation-help`} className="inspector-field-help">{equationHelp}</div>
          {children}
        </div>
        {showCauses ? <div className="equation-editor-causes" aria-label="Equation inputs">
          <span className="equation-editor-causes-title">Inputs <span className="equation-input-hint">· click to insert</span></span>
          {causes.length ? <ul>{causes.map((cause) => <li key={`${cause.role}:${cause.id ?? cause.label}`}>
            {cause.role === "unknown"
              ? <span className="equation-editor-cause is-unknown">{cause.label}</span>
              : <button type="button" className="equation-editor-cause" title={`Insert ${normalizeIdentifier(cause.label)} into the equation`} onClick={() => insertCause(cause)}>{cause.label}</button>}
            {roleLabel[cause.role] ? <small> · {roleLabel[cause.role]}</small> : null}
          </li>)}</ul> : <p className="inspector-field-help">Nothing yet. Names used in the equation appear here.</p>}
        </div> : null}
      </div>
    </div>
  );
}

function EditableNameHeading({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const cancelled = useRef(false);
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [draft, name]);
  return <Textarea ref={fieldRef} className="inspector-name-input" aria-label="Variable name" rows={1} maxLength={80} value={draft ?? name}
    onFocus={() => { cancelled.current = false; setDraft(name); }}
    onChange={(event) => setDraft(event.target.value)}
    onBlur={(event) => {
      const next = event.currentTarget.value.trim();
      if (!cancelled.current && next && next !== name) onSave(next);
      setDraft(null);
    }}
    onKeyDown={(event) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancelled.current = true; event.currentTarget.blur(); }
      if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.blur(); }
    }} />;
}

/** Vensim's loop marker settings: the label inside the circle (R, B, R1, B1… or anything) and which way the arrow turns. */
function LoopMarkerFields({ node, onRename, onDirection }: { node: GraphNode; onRename: (label: string) => void; onDirection: (direction: LoopDirection) => void }) {
  const [draft, setDraft] = useState(node.label);
  const direction = node.loopDirection ?? "clockwise";
  const commit = (label: string) => {
    const next = label.trim().slice(0, 24);
    setDraft(next || node.label);
    if (next && next !== node.label) onRename(next);
  };
  return (
    <div className="loop-marker-fields">
      <fieldset>
        <legend>Label</legend>
        <div className="loop-marker-presets" role="group" aria-label="Common loop labels">
          {LOOP_LABEL_PRESETS.map((preset) => (
            <button key={preset} type="button" className="loop-marker-choice" aria-pressed={node.label === preset} onClick={() => commit(preset)}>{preset}</button>
          ))}
        </div>
        <label className="sr-only" htmlFor={`loop-label-${node.id}`}>Custom label</label>
        <Input id={`loop-label-${node.id}`} value={draft} maxLength={24} placeholder="Custom label, e.g. B3 or Word of mouth" onChange={(event) => setDraft(event.target.value)} onBlur={() => commit(draft)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(draft); } }} />
        <p className="inspector-field-help">R marks a reinforcing loop, B a balancing one; number them to tell loops apart.</p>
      </fieldset>
      <fieldset>
        <legend>Direction</legend>
        <div className="loop-marker-directions" role="radiogroup" aria-label="Arrow direction">
          {LOOP_DIRECTIONS.map((option) => (
            <button key={option} type="button" role="radio" aria-checked={direction === option} className="loop-marker-choice" onClick={() => onDirection(option)}>
              <svg viewBox="0 0 28 28" width="20" height="20" aria-hidden="true" focusable="false"><path d={loopArrowGeometry(28, option).arc} fill="none" stroke="currentColor" strokeWidth="1.6" /><path d={loopArrowGeometry(28, option).head} fill="currentColor" /></svg>
              {option === "clockwise" ? "Clockwise" : "Counter-clockwise"}
            </button>
          ))}
        </div>
        <p className="inspector-field-help">Turn the arrow the way the loop runs around this part of the diagram.</p>
      </fieldset>
    </div>
  );
}

function InspectorPanel({ node, errors, unitIssues = [], equationIssues = [], unitSuggestion = null, nodes, edges, canOfferGuide, onOpenGuide, onUpdateNode, onRename }: { node: GraphNode; errors: string[]; unitIssues?: string[]; equationIssues?: string[]; unitSuggestion?: { units: string; from: GraphEdge } | null; nodes: GraphNode[]; edges: GraphEdge[]; canOfferGuide: boolean; onOpenGuide: () => void; onUpdateNode: (nodeId: string, patch: Partial<Pick<GraphNode, "units" | "value" | "initialValue" | "equation" | "loopDirection">>) => void; onRename: (nodeId: string, label: string) => void }) {
  const [initialValueDraft, setInitialValueDraft] = useState(() => node.initialValue !== undefined ? String(node.initialValue) : node.value ?? "");
  const [equationDraft, setEquationDraft] = useState(() => node.equation ?? (node.kind === "stock" ? "" : node.value ?? ""));
  const [unitsDraft, setUnitsDraft] = useState(() => node.units ?? "");
  const structuralFlow = node.kind === "stock" ? structuralNetFlow(node, nodes, edges) : "";

  function commitInitialValue() {
    const nextValue = Number(initialValueDraft);
    if (!Number.isFinite(nextValue)) return;
    onUpdateNode(node.id, { initialValue: nextValue, value: String(nextValue) });
  }

  function commitEquation() {
    const nextEquation = equationDraft.trim();
    // A stock's INTEG equation is optional: clearing it returns to the diagram's inflows − outflows.
    if (node.kind === "stock") { setEquationDraft(nextEquation); onUpdateNode(node.id, { equation: nextEquation || undefined }); return; }
    if (!nextEquation) return;
    onUpdateNode(node.id, { equation: nextEquation, value: nextEquation });
  }

  function commitUnits(value = unitsDraft) {
    const nextUnits = value.trim().slice(0, 40);
    setUnitsDraft(nextUnits);
    onUpdateNode(node.id, { units: nextUnits || undefined });
  }

  return (
    <div className="inspector-panel">
      <div className="inspector-head">
        {node.kind === "variable" || node.kind === "stock" || node.kind === "flow" ? <EditableNameHeading key={node.id} name={node.label} onSave={(name) => onRename(node.id, name)} /> : <div><h2>{node.label}</h2></div>}
      </div>
      {errors.length ? <div className="inspector-error" role="alert"><div className="inspector-error-heading"><span className="inspector-error-icon" aria-hidden="true">!</span><strong>Simulation error</strong></div>{errors.map((error) => <p key={error}>{error}</p>)}</div> : null}
      {node.kind === "loop" ? <LoopMarkerFields key={node.id} node={node} onRename={(label) => onRename(node.id, label)} onDirection={(loopDirection) => onUpdateNode(node.id, { loopDirection })} /> : null}
      {node.kind === "variable" || node.kind === "stock" || node.kind === "flow" ? (
        <EquationEditor
          idPrefix={`inspector-${node.id}`}
          hideName
          name={node.label}
          onNameChange={(label) => onRename(node.id, label)}
          unitsField={<>
            {/* Units already used elsewhere in the project are one click away; the connected element's come first. */}
            <UnitChoice id={`units-${node.id}`} value={unitsDraft} options={node.kind === "stock" ? mergeUnitOptions(stockUnitOptions(node, edges), projectQuantityOptions(nodes, edges)) : projectUnitOptions(nodes, edges)} placeholder={node.kind === "stock" ? "e.g. rabbit" : "e.g. people, dollars, people/day"} ariaLabel="Units" invalid={unitIssues.length > 0} describedBy={`units-help-${node.id}`} onChange={setUnitsDraft} onCommit={(value) => commitUnits(value)} />
            {unitIssues.length ? <p className="inspector-field-error" id={`units-help-${node.id}`} role="alert">{unitIssues[0]}</p>
              : unitSuggestion && !unitsDraft.trim() ? <p className="inspector-field-help" id={`units-help-${node.id}`}>{unitSuggestion.from.label?.trim() || "A connected flow"} is measured in “{unitSuggestion.from.units}”, so this stock is usually in {unitSuggestion.units}. <button type="button" className="edge-edit-link" onClick={() => commitUnits(unitSuggestion.units)}>Use {unitSuggestion.units}</button></p>
              : <p className="inspector-field-help" id={`units-help-${node.id}`}>{node.kind === "stock" ? "What this stock measures, e.g. deer or dollars." : "Use kg/day for a rate or dmnl for a dimensionless value."}</p>}
          </>}
          prefix={node.kind === "stock" ? "= INTEG (" : "="}
          equationLabel={node.kind === "stock" ? "Net rate" : "Equation"}
          equation={equationDraft}
          placeholder={node.kind === "stock" ? (structuralFlow || "inflow - outflow") : "10 or Demand * 0.2"}
          onEquationChange={setEquationDraft}
          onEquationCommit={commitEquation}
          equationHelp={node.kind === "stock"
            ? (structuralFlow ? "Leave blank to use connected inflows minus outflows. Enter an equation to override." : "Connect flows or enter inflows minus outflows.")
            : "Reference other elements by name with underscores for spaces (order_rate), plus TIME, + − × ÷, and functions such as MIN, IF THEN ELSE, STEP, PULSE, DELAY3 or WITH LOOKUP."}
          equationIssues={equationIssues}
          causes={node.kind === "stock" ? stockCauses(node, nodes, edges) : node.kind === "variable" ? variableCauses({ ...node, equation: equationDraft }, nodes, edges) : equationCauses(equationDraft, nodes, edges)}
          showCauses={node.kind === "stock" || (node.kind === "variable" ? variableCauses({ ...node, equation: equationDraft }, nodes, edges).length > 0 : equationCauses(equationDraft, nodes, edges).length > 0)}
        >
          {node.kind === "stock" ? (
            <div className="equation-editor-initial">
              <label htmlFor={`initial-value-${node.id}`}>Initial value{unitsDraft.trim() ? ` (${unitsDraft.trim()})` : ""}</label>
              <Input id={`initial-value-${node.id}`} type="number" inputMode="decimal" step="any" value={initialValueDraft} onChange={(event) => setInitialValueDraft(event.target.value)} onBlur={commitInitialValue} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitInitialValue(); event.currentTarget.blur(); } }} />
            </div>
          ) : null}
        </EquationEditor>
      ) : <p className="inspector-detail">{node.detail}</p>}
      {canOfferGuide ? (
        <>
          <div className="inspector-divider" />
          <div className="inspector-guidance">
            <div><strong>Want a second perspective?</strong><span>Ask the assistant about this part of the model.</span></div>
          </div>
          <Button variant="secondary" className="full-button" onClick={onOpenGuide}>Ask the assistant</Button>
        </>
      ) : null}
    </div>
  );
}

function EdgeInspectorPanel({ edge, errors, nodes, edges = [] }: { edge: GraphEdge; errors: string[]; nodes: GraphNode[]; edges?: GraphEdge[] }) {
  const source = nodes.find((node) => node.id === edge.from)?.label ?? edge.from;
  const targetFlow = edges.find((candidate) => candidate.id === edge.to && candidate.kind === "flow");
  const target = nodes.find((node) => node.id === edge.to)?.label ?? (targetFlow ? `${targetFlow.label?.trim() || "Flow"} (flow)` : edge.to);
  return (
    <div className="inspector-panel">
      <div className="inspector-head">
        <div><span className="eyebrow">Selected connection</span><h2>{edge.label?.trim() || "Arrow"}</h2></div>
      </div>
      {errors.length ? <div className="inspector-error" role="alert"><div className="inspector-error-heading"><span className="inspector-error-icon" aria-hidden="true">!</span><strong>Simulation error</strong></div>{errors.map((error) => <p key={error}>{error}</p>)}</div> : null}
      <p className="inspector-detail">This connection carries influence or flow between two model elements.</p>
      <dl className="field-list">
        <div className="field-row"><dt>Type</dt><dd>{edge.kind === "flow" ? "flow" : "causal arrow"}</dd></div>
        <div className="field-row"><dt>From</dt><dd>{source}</dd></div>
        <div className="field-row"><dt>To</dt><dd>{target}</dd></div>
        {edge.kind === "flow" ? <div className="field-row"><dt>Rate</dt><dd className="field-value-muted">{edge.equation?.trim() || "Missing equation"}</dd></div> : null}
        {edge.kind !== "flow" && edge.polarity ? <div className="field-row"><dt>Polarity</dt><dd>{edge.polarity}</dd></div> : null}
      </dl>
    </div>
  );
}

function IssuesPanel({ diagnostics, onFocus }: { diagnostics: Diagnostic[]; onFocus: (diagnostic: Diagnostic) => void }) {
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === "error").length;
  const notes = diagnostics.length - errors;

  if (!diagnostics.length) {
    return (
      <div className="issues-panel">
        <div className="panel-intro"><h2>No open issues</h2><p>No issues detected in the current model. Run a simulation to check its behaviour over time.</p></div>
      </div>
    );
  }

  return (
    <div className="issues-panel">
      <div className="panel-intro">
        <Badge tone={errors ? "coral" : "neutral"}>{errors ? "Needs attention" : "Notes"}</Badge>
        <h2>{errors ? `${errors} ${errors === 1 ? "error" : "errors"}` : `${notes} ${notes === 1 ? "note" : "notes"}`}{errors && notes ? ` · ${notes} ${notes === 1 ? "note" : "notes"}` : ""}</h2>
        <p>Errors stop the simulation. Notes are gaps worth checking before you trust the result.</p>
      </div>
      <div className="issue-list" role="list" aria-label="Model issues">
        {diagnostics.map((diagnostic, index) => (
          <Button key={`${diagnostic.code}-${index}`} type="button" variant="ghost" size="sm" className={cn("issue-item", diagnostic.severity === "error" ? "issue-item--error" : diagnostic.severity === "info" ? "issue-item--info" : "issue-item--warning")} onClick={() => onFocus(diagnostic)} role="listitem">
            <span className="issue-severity" aria-hidden="true">{diagnostic.severity === "error" ? "!" : diagnostic.severity === "info" ? "i" : "·"}</span>
            <span><strong>{diagnostic.severity === "error" ? "Error" : diagnostic.severity === "info" ? "Tip" : "Note"}</strong><small>{diagnostic.message}</small></span>
          </Button>
        ))}
      </div>
    </div>
  );
}
