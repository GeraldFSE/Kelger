import { isPhysicalFlowConnection, type GraphEdge, type GraphNode } from "@/lib/demo-model";
import { evaluateTree, expressionReferences, parseExpression, type Expression } from "@/lib/equation";
import { BUILTIN_IDENTIFIERS, compileSimulationModel, DEFAULT_SIMULATION_SETTINGS, normalizeIdentifier, normalizeSettings, type SimParameter, type SimulationIssue, type SimulationSettings, type SimulationVariation } from "@/lib/sim-model";
import { runSimulationModel } from "@/lib/sim-engine";
import { missingArrowIssues } from "@/lib/equation-arrows";
import { resolveShadows } from "@/lib/shadow-variables";

export { normalizeIdentifier, DEFAULT_SIMULATION_SETTINGS, listSimulationParameters, MAX_INTEGRATION_STEPS, MAX_SAVED_POINTS } from "@/lib/sim-model";
export type { SimulationIssue, SimulationIssueCode, SimulationSettings, SimulationVariation, SimParameter } from "@/lib/sim-model";

export type SimulationMode = "sfd" | "cld";

export type SimulationPoint = {
  time: number;
  values: Record<string, number>;
  /** The model elements represented by this animation frame. */
  activeNodeIds?: string[];
  activeEdgeIds?: string[];
};

export type SimulationSeries = {
  id: string;
  label: string;
  kind: "stock" | "flow";
  units?: string;
  values: number[];
};

/** Options for the legacy `simulateModel(nodes, edges, steps, timeStep, options)` entry point. */
export type SimulationOptions = SimulationVariation & {
  /** Legacy alias of `globalDelay`: a deterministic delay applied to every flow, in the model's time units. */
  delay?: number;
  /** The first time point in the global simulation window. */
  startTime?: number;
  /** Output interval; defaults to the time step. */
  savePer?: number;
  /** If omitted, infer a single time unit from declared model units. */
  timeUnit?: string;
  allowNegativeStocks?: boolean;
};

export type SimulationResult = {
  mode: SimulationMode;
  points: SimulationPoint[];
  series: SimulationSeries[];
  initialUsers: number;
  finalUsers: number;
  peakUsers: number;
  netChange: number;
  timeStep: number;
  duration: number;
  settings: SimulationSettings;
  /** Structured problems tied to model elements; `errors`/`warnings` are their messages. */
  issues: SimulationIssue[];
  warnings: string[];
  errors: string[];
  /** Constants found in the model (sensitivity candidates) and those acting as delay times. */
  parameters: SimParameter[];
  delays: SimParameter[];
};

export type ExpressionCheck =
  | { ok: true; references: string[] }
  | { ok: false; error: string; references: string[]; unknownReferences: string[] };

export function checkExpression(expression: string, knownNames: Iterable<string>): ExpressionCheck {
  let tree: Expression;
  try { tree = parseExpression(expression); }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : "Invalid equation", references: [], unknownReferences: [] }; }
  const references = expressionReferences(tree).filter((name) => !BUILTIN_IDENTIFIERS.has(name));
  const known = new Set([...knownNames].map(normalizeIdentifier));
  const unknownReferences = references.filter((name) => !known.has(name));
  if (unknownReferences.length) return { ok: false, error: `Unknown variable “${unknownReferences[0]}”`, references, unknownReferences };
  return { ok: true, references };
}

export function evaluateExpression(expression: string, values: Map<string, number>) {
  return evaluateTree(parseExpression(expression), values);
}

function messagesOf(issues: SimulationIssue[], severity: SimulationIssue["severity"]) {
  return [...new Set(issues.filter((issue) => issue.severity === severity).map((issue) => issue.message))];
}

function emptyResult(issues: SimulationIssue[], settings: SimulationSettings, mode: SimulationMode = "sfd"): SimulationResult {
  return {
    mode,
    points: [],
    series: [],
    initialUsers: 0,
    finalUsers: 0,
    peakUsers: 0,
    netChange: 0,
    timeStep: settings.timeStep,
    duration: 0,
    settings,
    issues,
    warnings: messagesOf(issues, "warning"),
    errors: messagesOf(issues, "error"),
    parameters: [],
    delays: [],
  };
}

function isCausalLoopModel(nodes: GraphNode[], edges: GraphEdge[]) {
  // An empty canvas stays on the SFD validation path so the existing
  // "add a stock" guidance remains useful. Once a model has elements, a
  // graph made only of variables/loop markers and causal links is a CLD.
  return nodes.length > 0
    && nodes.every((node) => node.kind === "variable" || node.kind === "loop")
    && edges.every((edge) => edge.kind !== "flow");
}

function simulateCausalLoop(nodes: GraphNode[], edges: GraphEdge[], settings: SimulationSettings): SimulationResult {
  const modelNodes = nodes.filter((node) => node.kind !== "loop");
  const nodeIds = new Set(modelNodes.map((node) => node.id));
  const causalEdges = edges.filter((edge) => edge.kind !== "flow" && nodeIds.has(edge.from) && nodeIds.has(edge.to));
  const issues: SimulationIssue[] = [];

  if (modelNodes.length < 2) issues.push({ code: "invalid_stock_flow", severity: "error", message: "Add at least two variables before running a CLD animation.", nodeIds: [], linkIds: [] });
  if (!causalEdges.length) issues.push({ code: "invalid_stock_flow", severity: "error", message: "Add at least one causal link before running a CLD animation.", nodeIds: [], linkIds: [] });
  for (const edge of edges.filter((candidate) => candidate.kind !== "flow")) {
    const label = edge.label?.trim() || "This causal link";
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
      issues.push({ code: "invalid_stock_flow", severity: "error", message: `${label} points to an element that is not part of the CLD.`, nodeIds: [], linkIds: [edge.id] });
      continue;
    }
    if (!edge.polarity) issues.push({ code: "invalid_argument", severity: "error", message: `${label} needs a + or - polarity before the CLD can be animated.`, nodeIds: [], linkIds: [edge.id] });
  }
  if (issues.length) return emptyResult(issues, settings, "cld");

  const safeSteps = Math.min(240, Math.max(1, Math.round((settings.finalTime - settings.initialTime) / settings.timeStep)));
  const points: SimulationPoint[] = [];
  for (let step = 0; step <= safeSteps; step += 1) {
    const edge = causalEdges[step % causalEdges.length];
    points.push({
      time: settings.initialTime + step * settings.timeStep,
      values: {},
      activeNodeIds: [edge.from, edge.to],
      activeEdgeIds: [edge.id],
    });
  }

  return {
    ...emptyResult([], settings, "cld"),
    points,
    duration: safeSteps * settings.timeStep,
    warnings: ["CLD replay is qualitative: it shows causal influence and feedback structure, not numeric forecasts."],
  };
}

/**
 * Runs the local Simfella-style model animation. SFDs use deterministic Euler
 * integration. CLDs use a qualitative causal replay because a CLD expresses
 * signed influence and feedback structure, not accumulated numeric levels.
 *
 * `steps` and `timeStep` define the window (`finalTime = startTime + steps × timeStep`)
 * for callers that predate `simulate()`.
 */
export function simulateModel(nodes: GraphNode[], edges: GraphEdge[], steps = 24, timeStep = 1, options: SimulationOptions = {}): SimulationResult {
  const safeSteps = Math.min(240, Math.round(steps));
  const safeTimeStep = timeStep;
  const initialTime = typeof options.startTime === "number" && Number.isFinite(options.startTime) ? options.startTime : 0;
  const { startTime: _startTime, savePer, timeUnit, allowNegativeStocks, delay, ...variation } = options;
  void _startTime;
  return simulate(nodes, edges, { initialTime, finalTime: initialTime + safeSteps * safeTimeStep, timeStep: safeTimeStep, savePer: savePer ?? safeTimeStep, timeUnit, allowNegativeStocks }, { ...variation, globalDelay: variation.globalDelay ?? delay });
}

/** Preferred entry point: Vensim-style settings plus one labelled variation. */
/** `requireArrows`: refuse to run a model whose equations read something no arrow brings in (Vensim's rule; the Studio sets it). */
export type SimulateOptions = { requireArrows?: boolean };

export function simulate(drawnNodes: GraphNode[], drawnEdges: GraphEdge[], settingsInput: Partial<SimulationSettings> = {}, variation: SimulationVariation = {}, options: SimulateOptions = {}): SimulationResult {
  // Shadow variables are drawing aids: the run sees their arrows as arrows from the original.
  const { nodes, edges } = resolveShadows(drawnNodes, drawnEdges);
  if (options.requireArrows && !isCausalLoopModel(nodes, edges)) {
    const missing = missingArrowIssues(drawnNodes, drawnEdges);
    if (missing.length) {
      const { settings } = normalizeSettings({ ...DEFAULT_SIMULATION_SETTINGS, ...settingsInput });
      return emptyResult(missing.map((issue) => ({ code: "missing_arrow" as const, severity: "error" as const, message: issue.message, nodeIds: issue.nodeIds, linkIds: issue.linkIds })), settings);
    }
  }
  const provided = Object.fromEntries(Object.entries(settingsInput).filter(([, value]) => value !== undefined));
  const timeStep = typeof provided.timeStep === "number" ? provided.timeStep : DEFAULT_SIMULATION_SETTINGS.timeStep;
  // SAVEPER defaults to the time step so every integration point is reported unless the caller asks for fewer.
  const settings: SimulationSettings = { ...DEFAULT_SIMULATION_SETTINGS, savePer: timeStep, ...provided };
  if (isCausalLoopModel(nodes, edges)) {
    const normalized = normalizeSettings(settings);
    if (normalized.issues.some((issue) => issue.severity === "error")) return emptyResult(normalized.issues, normalized.settings, "cld");
    return simulateCausalLoop(nodes, edges, normalized.settings);
  }

  const compiled = compileSimulationModel(nodes, edges, settings, variation);
  if (!compiled.model) return emptyResult(compiled.issues, settings);
  const model = compiled.model;
  const globalDelay = model.globalDelay;
  const issues = [...model.warnings];
  if (globalDelay > 0) issues.push({ code: "invalid_argument", severity: "warning", message: `Flow effects are delayed by ${globalDelay} time unit${globalDelay === 1 ? "" : "s"}.`, nodeIds: [], linkIds: [] });

  const run = runSimulationModel(model);
  if (run.issues.length) return { ...emptyResult([...run.issues, ...issues], model.settings), parameters: model.parameters, delays: model.delays };

  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const flowEdgeById = new Map(edges.filter((edge) => edge.kind === "flow").map((edge) => [edge.id, edge]));
  const flowNodes = nodes.filter((node) => node.kind === "flow");
  const points: SimulationPoint[] = run.samples.map((sample) => {
    const activeNodeIds = new Set<string>();
    const activeEdgeIds = new Set<string>();
    for (const [flowId, value] of Object.entries(sample.flows)) {
      if (Math.abs(value) < 1e-9) continue;
      const flowEdge = flowEdgeById.get(flowId);
      if (flowEdge) { activeEdgeIds.add(flowEdge.id); activeNodeIds.add(flowEdge.from); activeNodeIds.add(flowEdge.to); continue; }
      if (!nodeMap.get(flowId)) continue;
      activeNodeIds.add(flowId);
      for (const edge of edges) {
        if (!isPhysicalFlowConnection(nodeMap.get(edge.from), nodeMap.get(edge.to))) continue;
        if (edge.from !== flowId && edge.to !== flowId) continue;
        activeEdgeIds.add(edge.id); activeNodeIds.add(edge.from); activeNodeIds.add(edge.to);
      }
    }
    return { time: sample.time, values: sample.values, activeNodeIds: [...activeNodeIds], activeEdgeIds: [...activeEdgeIds] };
  });

  const stockSeries: SimulationSeries[] = model.stocks.map((stock) => ({
    id: stock.id,
    label: stock.label,
    kind: "stock",
    ...(stock.units ? { units: stock.units } : {}),
    values: run.samples.map((sample) => sample.values[stock.name] ?? 0),
  }));
  const flowSeries: SimulationSeries[] = [
    ...flowNodes.map((node) => ({ id: node.id, label: node.label, units: node.units?.trim() })),
    ...[...flowEdgeById.values()].map((edge) => ({ id: edge.id, label: edge.label?.trim() || "Flow", units: edge.units?.trim() })),
  ].map((flow) => ({
    id: flow.id,
    label: flow.label,
    kind: "flow" as const,
    ...(flow.units ? { units: flow.units } : {}),
    values: run.samples.map((sample) => sample.flows[flow.id] ?? 0),
  }));

  const primarySeries = stockSeries[0]?.values ?? [];
  const initialUsers = primarySeries[0] ?? 0;
  const finalUsers = primarySeries.at(-1) ?? initialUsers;
  const peakUsers = primarySeries.length ? Math.max(...primarySeries) : initialUsers;
  const lastTime = run.samples.at(-1)?.time ?? model.settings.initialTime;

  return {
    mode: "sfd",
    points,
    series: [...stockSeries, ...flowSeries],
    initialUsers,
    finalUsers,
    peakUsers,
    netChange: finalUsers - initialUsers,
    timeStep: model.settings.timeStep,
    duration: lastTime - model.settings.initialTime,
    settings: model.settings,
    issues,
    warnings: messagesOf(issues, "warning"),
    errors: [],
    parameters: model.parameters,
    delays: model.delays,
  };
}
