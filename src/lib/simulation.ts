import { canCreateFlowConnection, isPhysicalFlowConnection, type GraphEdge, type GraphNode } from "@/lib/demo-model";
import { evaluateTree, expressionReferences, parseExpression, type Expression } from "@/lib/equation";
import { checkModelDimensions } from "@/lib/dimensions";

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

export type SimulationOptions = {
  /** An editable variable whose numeric value should be overridden for this run. */
  parameterId?: string;
  parameterValue?: number;
  /** A deterministic global delay, in the model's time units. */
  delay?: number;
  /** The first time point in the global simulation window. */
  startTime?: number;
  /** If omitted, infer a single time unit from declared model units. */
  timeUnit?: string;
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
  warnings: string[];
  errors: string[];
};

export function normalizeIdentifier(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
}

const BUILTIN_IDENTIFIERS = new Set(["time", "dt", "time_step"]);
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

function parseNumeric(value: string | number | undefined) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (!value?.trim()) return null;
  const parsed = Number(value.replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function addNodeValues(values: Map<string, number>, node: GraphNode, value: number) {
  values.set(normalizeIdentifier(node.id), value);
  values.set(normalizeIdentifier(node.label), value);
}

function emptyResult(errors: string[] = [], warnings: string[] = [], mode: SimulationMode = "sfd"): SimulationResult {
  return {
    mode,
    points: [],
    series: [],
    initialUsers: 0,
    finalUsers: 0,
    peakUsers: 0,
    netChange: 0,
    timeStep: 1,
    duration: 0,
    warnings,
    errors,
  };
}

function getSimulationEntities(nodes: GraphNode[]) {
  return nodes.filter((node) => node.kind === "variable" || node.kind === "stock" || node.kind === "flow");
}

function validateSimulationModel(nodes: GraphNode[], edges: GraphEdge[]) {
  const entities = getSimulationEntities(nodes);
  const errors: string[] = [];
  const labels = new Map<string, string>();

  for (const entity of entities) {
    const label = entity.label.trim();
    if (!label) {
      errors.push(`${entity.kind} needs a name before the model can run.`);
      continue;
    }
    const normalizedLabel = normalizeIdentifier(label);
    const previousLabel = labels.get(normalizedLabel);
    if (previousLabel) errors.push(`“${label}” uses the same simulation name as “${previousLabel}”. Give each element a unique name.`);
    labels.set(normalizedLabel, label);
  }

  const stockNodes = nodes.filter((node) => node.kind === "stock");
  const equationNodes = nodes.filter((node) => node.kind === "variable" || node.kind === "flow");
  const flowEdges = edges.filter((edge) => edge.kind === "flow");
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  if (!stockNodes.length) errors.push("Add at least one stock before running an SFD simulation.");
  for (const stock of stockNodes) {
    if (parseNumeric(stock.initialValue) === null && parseNumeric(stock.value) === null) {
      errors.push(`${stock.label || "This stock"} needs an initial value, such as 100.`);
    }
  }
  for (const node of equationNodes) {
    if (!(node.equation?.trim() || node.value?.trim())) {
      errors.push(`${node.label || "This element"} needs an equation, such as 10 or demand * 0.2.`);
    }
  }
  for (const edge of flowEdges) {
    const source = nodeMap.get(edge.from);
    const target = nodeMap.get(edge.to);
    const label = edge.label?.trim() || "This flow";
    if (!canCreateFlowConnection(source, target)) errors.push(`${label} must connect a stock to a stock or cloud.`);
    if (!edge.label?.trim()) errors.push("Each flow needs a name before the model can run.");
    if (!edge.equation?.trim()) errors.push(`${label} needs a rate equation, such as 10 or demand * 0.2.`);
    const normalizedLabel = normalizeIdentifier(label);
    const previousLabel = labels.get(normalizedLabel);
    if (previousLabel) errors.push(`“${label}” uses the same simulation name as “${previousLabel}”. Give each element a unique name.`);
    labels.set(normalizedLabel, label);
  }

  const equations = [...equationNodes, ...flowEdges];
  const equationNames = new Map<string, string>();
  for (const entity of equations) {
    equationNames.set(normalizeIdentifier(entity.id), entity.id);
    equationNames.set(normalizeIdentifier(entity.label ?? entity.id), entity.id);
  }
  const dependencies = new Map<string, string[]>();
  for (const entity of equations) {
    try {
      const refs = expressionReferences(parseExpression(entity.equation || ("value" in entity ? entity.value : "") || "0"));
      dependencies.set(entity.id, refs.flatMap((name) => equationNames.has(name) ? [equationNames.get(name)!] : []));
    } catch (error) { errors.push(`${entity.label}: ${error instanceof Error ? error.message : "Invalid equation"}.`); }
  }

  const sortedIds: string[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();
  function visit(id: string): boolean {
    if (visited.has(id)) return true;
    if (visiting.has(id)) {
      const node = nodeMap.get(id);
      errors.push(`Circular dependency detected around ${node?.label || "this part of the model"}.`);
      return false;
    }
    visiting.add(id);
    let valid = true;
    for (const dependency of dependencies.get(id) ?? []) {
      if (!visit(dependency)) valid = false;
    }
    visiting.delete(id);
    visited.add(id);
    sortedIds.push(id);
    return valid;
  }
  for (const node of equations) visit(node.id);

  return { errors: [...new Set(errors)], stockNodes, equationNodes, flowEdges, dependencies, sortedIds };
}

function isCausalLoopModel(nodes: GraphNode[], edges: GraphEdge[]) {
  // An empty canvas stays on the SFD validation path so the existing
  // "add a stock" guidance remains useful. Once a model has elements, a
  // graph made only of variables/loop markers and causal links is a CLD.
  return nodes.length > 0
    && nodes.every((node) => node.kind === "variable" || node.kind === "loop")
    && edges.every((edge) => edge.kind !== "flow");
}

function simulateCausalLoop(nodes: GraphNode[], edges: GraphEdge[], steps: number, timeStep: number, startTime: number): SimulationResult {
  const modelNodes = nodes.filter((node) => node.kind !== "loop");
  const nodeIds = new Set(modelNodes.map((node) => node.id));
  const causalEdges = edges.filter((edge) => edge.kind !== "flow" && nodeIds.has(edge.from) && nodeIds.has(edge.to));
  const errors: string[] = [];

  if (modelNodes.length < 2) errors.push("Add at least two variables before running a CLD animation.");
  if (!causalEdges.length) errors.push("Add at least one causal link before running a CLD animation.");
  for (const edge of edges.filter((candidate) => candidate.kind !== "flow")) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
      errors.push(`${edge.label?.trim() || "This causal link"} points to an element that is not part of the CLD.`);
      continue;
    }
    if (!edge.polarity) errors.push(`${edge.label?.trim() || "This causal link"} needs a + or - polarity before the CLD can be animated.`);
  }
  if (errors.length) return emptyResult([...new Set(errors)], [], "cld");

  const safeSteps = Math.min(240, Math.max(1, Math.round(steps)));
  const safeTimeStep = Number.isFinite(timeStep) && timeStep > 0 ? timeStep : 1;
  const points: SimulationPoint[] = [];
  for (let step = 0; step <= safeSteps; step += 1) {
    const edge = causalEdges[step % causalEdges.length];
    points.push({
      time: startTime + step * safeTimeStep,
      values: {},
      activeNodeIds: [edge.from, edge.to],
      activeEdgeIds: [edge.id],
    });
  }

  return {
    mode: "cld",
    points,
    series: [],
    initialUsers: 0,
    finalUsers: 0,
    peakUsers: 0,
    netChange: 0,
    timeStep: safeTimeStep,
    duration: safeSteps * safeTimeStep,
    warnings: ["CLD replay is qualitative: it shows causal influence and feedback structure, not numeric forecasts."],
    errors: [],
  };
}

/**
 * Runs the local Simfella-style model animation. SFDs use deterministic Euler
 * integration. CLDs use a qualitative causal replay because a CLD expresses
 * signed influence and feedback structure, not accumulated numeric levels.
 */
export function simulateModel(nodes: GraphNode[], edges: GraphEdge[], steps = 24, timeStep = 1, options: SimulationOptions = {}): SimulationResult {
  const safeStartTime = typeof options.startTime === "number" && Number.isFinite(options.startTime) ? options.startTime : 0;
  if (isCausalLoopModel(nodes, edges)) return simulateCausalLoop(nodes, edges, steps, timeStep, safeStartTime);
  return simulateStockFlowModel(nodes, edges, steps, timeStep, options);
}

/**
 * Runs the stock-and-flow path: validate first, evaluate equations in
 * dependency order, then update each stock with deterministic Euler steps.
 * A flow → stock connection adds to a stock; a stock → flow connection drains it.
 * Flow-tool connections store the rate on the edge while keeping the canvas free
 * of a separate flow node, like a conventional stock-and-flow diagram.
 */
function simulateStockFlowModel(nodes: GraphNode[], edges: GraphEdge[], steps = 24, timeStep = 1, options: SimulationOptions = {}): SimulationResult {
  const safeSteps = Math.min(240, Math.max(1, Math.round(steps)));
  const safeTimeStep = Number.isFinite(timeStep) && timeStep > 0 ? timeStep : 1;
  const safeStartTime = typeof options.startTime === "number" && Number.isFinite(options.startTime) ? options.startTime : 0;
  const validation = validateSimulationModel(nodes, edges);
  const unitIssues = checkModelDimensions(nodes, edges, options.timeUnit);
  validation.errors.push(...unitIssues.filter((issue) => issue.severity === "error").map((issue) => issue.message));
  if (validation.errors.length) return emptyResult(validation.errors);

  const { stockNodes, equationNodes, flowEdges, sortedIds } = validation;
  const flowNodes = nodes.filter((node) => node.kind === "flow");
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const warnings: string[] = unitIssues.filter((issue) => issue.severity === "warning").map((issue) => issue.message);
  const currentStocks = new Map<string, number>();
  const staticValues = new Map<string, number>();
  const overriddenIds = new Set<string>();
  const parameter = options.parameterId ? nodes.find((node) => node.id === options.parameterId) : undefined;

  for (const node of nodes) {
    if (node.kind === "stock") continue;
    const numericValue = parseNumeric(node.value);
    if (numericValue !== null && !node.equation?.trim()) addNodeValues(staticValues, node, numericValue);
  }
  if (parameter?.kind === "variable" && typeof options.parameterValue === "number" && Number.isFinite(options.parameterValue)) {
    addNodeValues(staticValues, parameter, options.parameterValue);
    overriddenIds.add(parameter.id);
  }
  for (const stock of stockNodes) {
    const initial = parseNumeric(stock.initialValue) ?? parseNumeric(stock.value) ?? 0;
    currentStocks.set(stock.id, initial);
  }

  const inflows = new Map<string, string[]>(stockNodes.map((stock) => [stock.id, []]));
  const outflows = new Map<string, string[]>(stockNodes.map((stock) => [stock.id, []]));
  for (const edge of edges) {
    const source = nodeMap.get(edge.from);
    const target = nodeMap.get(edge.to);
    if (source?.kind === "flow" && target?.kind === "stock") inflows.get(target.id)?.push(source.id);
    if (source?.kind === "stock" && target?.kind === "flow") outflows.get(source.id)?.push(target.id);
  }
  for (const edge of flowEdges) {
    const source = nodeMap.get(edge.from);
    const target = nodeMap.get(edge.to);
    if (source?.kind === "cloud" && target?.kind === "stock") inflows.get(target.id)?.push(edge.id);
    if (source?.kind === "stock" && target?.kind === "stock") {
      outflows.get(source.id)?.push(edge.id);
      inflows.get(target.id)?.push(edge.id);
    }
    if (source?.kind === "stock" && target?.kind === "cloud") outflows.get(source.id)?.push(edge.id);
  }

  if (!flowNodes.length && !flowEdges.length) warnings.push("Add a flow and connect it to a stock to see the level change over time.");
  const connectedFlowIds = new Set([...inflows.values(), ...outflows.values()].flat());
  for (const flow of flowNodes) {
    if (!connectedFlowIds.has(flow.id)) warnings.push(`${flow.label} is not connected to a stock, so it will not change a level.`);
  }
  for (const stock of stockNodes) {
    if (!connectedFlowIds.size || ![...(inflows.get(stock.id) ?? []), ...(outflows.get(stock.id) ?? [])].length) warnings.push(`${stock.label} has no connected flow, so it will remain flat.`);
  }

  const delay = typeof options.delay === "number" && Number.isFinite(options.delay) ? Math.max(0, Math.min(240, options.delay)) : 0;
  const delaySteps = Math.round(delay / safeTimeStep);
  const delayedFlowHistory = new Map<string, number[]>();
  if (delay > 0) warnings.push(`Flow effects are delayed by ${delay} time unit${delay === 1 ? "" : "s"}.`);

  const points: SimulationPoint[] = [];
  const flowValuesAtPoint: Array<Map<string, number>> = [];

  function evaluateEquations(time: number) {
    const values = new Map(staticValues);
    values.set("time", time);
    values.set("dt", safeTimeStep);
    values.set("time_step", safeTimeStep);
    for (const stock of stockNodes) addNodeValues(values, stock, currentStocks.get(stock.id) ?? 0);

    const flowValues = new Map<string, number>();
    for (const id of sortedIds) {
      const edge = flowEdges.find((candidate) => candidate.id === id);
      if (edge) {
        try {
          const value = evaluateExpression(edge.equation ?? "", values);
          values.set(normalizeIdentifier(edge.id), value);
          values.set(normalizeIdentifier(edge.label ?? edge.id), value);
          flowValues.set(edge.id, value);
        } catch (error) { throw new Error(`${edge.label || "Flow"}: ${error instanceof Error ? error.message : "Invalid equation"} at time ${time}.`); }
        continue;
      }
      const node = equationNodes.find((candidate) => candidate.id === id);
      if (!node) continue;
      if (overriddenIds.has(node.id)) {
        flowValues.set(node.id, staticValues.get(normalizeIdentifier(node.id)) ?? 0);
        continue;
      }
      const expression = node.equation?.trim() || node.value?.trim() || "";
      try {
        const value = evaluateExpression(expression, values);
        addNodeValues(values, node, value);
        if (node.kind === "flow") flowValues.set(node.id, value);
      } catch (error) {
        const detail = error instanceof Error ? error.message : "equation could not be evaluated";
        throw new Error(`${node.label}: ${detail} at time ${time}.`);
      }
    }
    return { values, flowValues };
  }

  for (let step = 0; step <= safeSteps; step += 1) {
    const time = safeStartTime + step * safeTimeStep;
    let evaluated: ReturnType<typeof evaluateEquations>;
    try {
      evaluated = evaluateEquations(time);
    } catch (error) {
      return emptyResult([error instanceof Error ? error.message : "The model could not be evaluated."]);
    }
    const point: SimulationPoint = {
      time,
      values: Object.fromEntries([...evaluated.values.entries()].filter(([key]) => key !== "dt" && key !== "time_step")),
    };
    points.push(point);

    const appliedFlowValues = new Map<string, number>();
    for (const [flowId, flowValue] of evaluated.flowValues) {
      const history = delayedFlowHistory.get(flowId) ?? [];
      history.push(flowValue);
      delayedFlowHistory.set(flowId, history);
      appliedFlowValues.set(flowId, delaySteps > 0 && step < delaySteps ? 0 : history[Math.max(0, step - delaySteps)] ?? flowValue);
    }
    flowValuesAtPoint.push(appliedFlowValues);
    const activeNodeIds = new Set<string>();
    const activeEdgeIds = new Set<string>();
    for (const [flowId, flowValue] of appliedFlowValues) {
      if (Math.abs(flowValue) < 1e-9) continue;
      const flowEdge = flowEdges.find((edge) => edge.id === flowId);
      if (flowEdge) {
        activeEdgeIds.add(flowEdge.id);
        activeNodeIds.add(flowEdge.from);
        activeNodeIds.add(flowEdge.to);
        continue;
      }
      const flowNode = flowNodes.find((node) => node.id === flowId);
      if (!flowNode) continue;
      activeNodeIds.add(flowNode.id);
      for (const edge of edges) {
        const source = nodeMap.get(edge.from);
        const target = nodeMap.get(edge.to);
        if (!isPhysicalFlowConnection(source, target)) continue;
        if (edge.from !== flowNode.id && edge.to !== flowNode.id) continue;
        activeEdgeIds.add(edge.id);
        activeNodeIds.add(edge.from);
        activeNodeIds.add(edge.to);
      }
    }
    point.activeNodeIds = [...activeNodeIds];
    point.activeEdgeIds = [...activeEdgeIds];
    if (step === safeSteps) break;

    for (const stock of stockNodes) {
      const inflow = (inflows.get(stock.id) ?? []).reduce((sum, flowId) => sum + (appliedFlowValues.get(flowId) ?? 0), 0);
      const outflow = (outflows.get(stock.id) ?? []).reduce((sum, flowId) => sum + (appliedFlowValues.get(flowId) ?? 0), 0);
      const nextValue = (currentStocks.get(stock.id) ?? 0) + (inflow - outflow) * safeTimeStep;
      currentStocks.set(stock.id, Math.max(0, nextValue));
    }
  }

  const stockSeries: SimulationSeries[] = stockNodes.map((node) => ({
    id: node.id,
    label: node.label,
    kind: "stock",
    ...(node.units?.trim() ? { units: node.units.trim() } : {}),
    values: points.map((point) => point.values[normalizeIdentifier(node.id)] ?? point.values[normalizeIdentifier(node.label)] ?? 0),
  }));
  const flowSeries: SimulationSeries[] = flowNodes.map((node) => ({
    id: node.id,
    label: node.label,
    kind: "flow",
    ...(node.units?.trim() ? { units: node.units.trim() } : {}),
    values: flowValuesAtPoint.map((flowValues) => flowValues.get(node.id) ?? 0),
  }));
  const edgeFlowSeries: SimulationSeries[] = flowEdges.map((edge) => ({
    id: edge.id,
    label: edge.label?.trim() || "Flow",
    kind: "flow",
    ...(edge.units?.trim() ? { units: edge.units.trim() } : {}),
    values: flowValuesAtPoint.map((flowValues) => flowValues.get(edge.id) ?? 0),
  }));
  const primarySeries = stockSeries[0]?.values ?? [];
  const initialUsers = primarySeries[0] ?? 0;
  const finalUsers = primarySeries.at(-1) ?? initialUsers;
  const peakUsers = primarySeries.length ? Math.max(...primarySeries) : initialUsers;

  return {
    mode: "sfd",
    points,
    series: [...stockSeries, ...flowSeries, ...edgeFlowSeries],
    initialUsers,
    finalUsers,
    peakUsers,
    netChange: finalUsers - initialUsers,
    timeStep: safeTimeStep,
    duration: safeSteps * safeTimeStep,
    warnings: [...new Set(warnings)],
    errors: [],
  };
}
