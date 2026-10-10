import { canCreateFlowConnection, type GraphEdge, type GraphNode } from "@/lib/demo-model";
import { EquationError, expressionReferences, immediateReferences, isStatefulFunction, parseExpression, stateInputReferences, type Expression } from "@/lib/equation";
import { checkModelDimensions, timeScaleFactor } from "@/lib/dimensions";

/**
 * Internal simulation model. The canvas graph (nodes, edges, positions) is
 * compiled into this UI-independent shape once per run; the engine in
 * `sim-engine.ts` only ever sees this. Every entity keeps the canvas IDs it
 * came from so issues and series can be traced back to model elements.
 */

/** Vensim-style control parameters. `savePer` is the output interval; integration always uses `timeStep`. */
export type SimulationSettings = {
  initialTime: number;
  finalTime: number;
  timeStep: number;
  savePer: number;
  /** If omitted, a single time unit is inferred from the declared model units. */
  timeUnit?: string;
  /**
   * Defaults to ordinary Euler accounting, including negative levels.
   * Set false to stop with a diagnostic when a stock would become negative;
   * outflow constraints must be expressed in the model, never by clamping levels.
   */
  allowNegativeStocks?: boolean;
};

export const DEFAULT_SIMULATION_SETTINGS: SimulationSettings = { initialTime: 0, finalTime: 24, timeStep: 1, savePer: 1 };
/** Upper bound on integration steps per run, so a tiny time step cannot hang the browser. */
export const MAX_INTEGRATION_STEPS = 50_000;
/**
 * Upper bound on saved output points per run. The Studio saves every step, so
 * this equals the step limit plus the initial point: course models such as a
 * 1 600-year run at TIME STEP 1/16 (25 601 points, which Vensim runs without
 * comment) stay inside it, and the step limit remains the binding one.
 */
export const MAX_SAVED_POINTS = MAX_INTEGRATION_STEPS + 1;

export type SimulationIssueCode =
  | "missing_stock"
  | "missing_name"
  | "duplicate_name"
  | "missing_initial_value"
  | "missing_equation"
  | "invalid_equation"
  | "unknown_variable"
  | "unsupported_function"
  | "circular_dependency"
  | "invalid_stock_flow"
  | "delay_nonpositive"
  | "invalid_time_step"
  | "invalid_time_range"
  | "invalid_save_period"
  | "nonfinite_result"
  | "negative_stock"
  | "division_by_zero"
  | "invalid_argument"
  | "units_invalid"
  | "unknown_parameter"
  | "step_limit"
  | "missing_arrow";

/** A simulation problem tied to the model elements it concerns. Errors stop the run; warnings do not. */
export type SimulationIssue = {
  code: SimulationIssueCode;
  severity: "error" | "warning";
  message: string;
  nodeIds: string[];
  linkIds: string[];
  /** The canvas ID of the equation-bearing element (node or flow edge) when the issue is about one equation. */
  variableId?: string;
  equation?: string;
  /** Simulation time at which a runtime failure happened. */
  time?: number;
};

/** What differs from the base run. Exactly one of the three should be used per run. */
export type SimulationVariation = {
  /** Override one constant (parameter) for this run. */
  parameterId?: string;
  parameterValue?: number;
  /** Override one delay-time parameter for this run. */
  delayId?: string;
  delayValue?: number;
  /** Override many constants at once (live slider simulation); not a labelled comparison. */
  parameterOverrides?: Record<string, number>;
  /**
   * Legacy global delay: every flow's effect on its stocks is delayed by this
   * many time units (a DELAY FIXED on each rate). Kept for models with no
   * named delay parameter.
   */
  globalDelay?: number;
};

export type SimStock = {
  id: string;
  name: string;
  label: string;
  initialValue: number;
  units?: string;
  /** Equations (flow nodes or flow edges) that add to / drain the stock, with the factor that scales each rate into the model's time unit. */
  inflows: Array<{ id: string; scale: number }>;
  outflows: Array<{ id: string; scale: number }>;
  /** Optional INTEG net-rate equation; when present it replaces `Σ inflows − Σ outflows` for this stock. */
  netEquation?: { expression: string; tree: Expression };
};

export type SimEquationRole = "flow" | "auxiliary" | "constant";

export type SimEquation = {
  id: string;
  name: string;
  label: string;
  role: SimEquationRole;
  expression: string;
  tree: Expression;
  /** Every name the expression reads. */
  references: string[];
  /** Names read only as the input of a level-based function; not a same-step dependency. */
  stateReferences: string[];
  nodeIds: string[];
  linkIds: string[];
  units?: string;
  /** For a constant read as a delay time: factor into the model's time unit (months in a yearly model → 1/12). */
  delayTimeScale?: number;
};

export type SimParameter = { id: string; label: string; value: number; units?: string };

export type SimulationModel = {
  settings: SimulationSettings;
  stocks: SimStock[];
  /** Equations in a valid evaluation order. */
  equations: SimEquation[];
  /** Equations that are plain numbers; candidates for sensitivity analysis. */
  parameters: SimParameter[];
  /** Parameters that act as a delay time (used as a delay-function argument or named as a delay). */
  delays: SimParameter[];
  /** Same-step dependencies by equation ID, for inspection and tests. */
  dependencies: Record<string, string[]>;
  /** Constant values fixed for this run (parameters plus any variation override), keyed by equation ID. */
  overrides: Record<string, number>;
  /** The variation applied, echoed for run metadata. */
  variation: SimulationVariation;
  globalDelay: number;
  /** Non-blocking notes gathered while compiling. */
  warnings: SimulationIssue[];
};

export function normalizeIdentifier(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
}

export const BUILTIN_IDENTIFIERS = new Set(["time", "dt", "time_step", "initial_time", "final_time", "saveper"]);

export function parseNumeric(value: string | number | undefined) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (!value?.trim()) return null;
  const parsed = Number(value.replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : null;
}

/** A parameter named like a delay counts as one even when no delay function reads it. */
const DELAY_NAME = /\bdelay\b|\blead time\b|\badjustment time\b/i;

function hasStatefulCall(tree: Expression): boolean {
  if (tree.kind === "binary") return hasStatefulCall(tree.left) || hasStatefulCall(tree.right);
  if (tree.kind !== "call") return false;
  return isStatefulFunction(tree.name) || tree.args.some(hasStatefulCall);
}

/** Names used as the delay-time argument of any level-based function. */
function delayTimeReferences(tree: Expression): string[] {
  if (tree.kind === "number" || tree.kind === "name") return [];
  if (tree.kind === "binary") return [...delayTimeReferences(tree.left), ...delayTimeReferences(tree.right)];
  const nested = tree.args.flatMap(delayTimeReferences);
  return isStatefulFunction(tree.name) && tree.args[1] ? [...expressionReferences(tree.args[1]), ...nested] : nested;
}

function issue(code: SimulationIssueCode, message: string, target: { nodeIds?: string[]; linkIds?: string[]; variableId?: string; equation?: string } = {}, severity: SimulationIssue["severity"] = "error"): SimulationIssue {
  return { code, severity, message, nodeIds: target.nodeIds ?? [], linkIds: target.linkIds ?? [], ...(target.variableId ? { variableId: target.variableId } : {}), ...(target.equation ? { equation: target.equation } : {}) };
}

export function normalizeSettings(settings: Partial<SimulationSettings> = {}): { settings: SimulationSettings; issues: SimulationIssue[] } {
  const issues: SimulationIssue[] = [];
  for (const [key, code] of [["initialTime", "invalid_time_range"], ["finalTime", "invalid_time_range"], ["timeStep", "invalid_time_step"], ["savePer", "invalid_save_period"]] as const) {
    if (settings[key] !== undefined && !Number.isFinite(settings[key])) issues.push(issue(code, `${key} must be a finite number.`));
  }
  const initialTime = Number.isFinite(settings.initialTime) ? settings.initialTime! : DEFAULT_SIMULATION_SETTINGS.initialTime;
  let finalTime = Number.isFinite(settings.finalTime) ? settings.finalTime! : initialTime + (DEFAULT_SIMULATION_SETTINGS.finalTime - DEFAULT_SIMULATION_SETTINGS.initialTime);
  let timeStep = Number.isFinite(settings.timeStep) ? settings.timeStep! : DEFAULT_SIMULATION_SETTINGS.timeStep;
  let savePer = Number.isFinite(settings.savePer) ? settings.savePer! : timeStep;
  if (timeStep <= 0) { issues.push(issue("invalid_time_step", `TIME STEP must be greater than zero (got ${timeStep}).`)); timeStep = DEFAULT_SIMULATION_SETTINGS.timeStep; }
  if (finalTime <= initialTime) { issues.push(issue("invalid_time_range", `FINAL TIME (${finalTime}) must be later than INITIAL TIME (${initialTime}).`)); finalTime = initialTime + timeStep; }
  if (savePer <= 0) { issues.push(issue("invalid_save_period", `SAVEPER must be greater than zero (got ${savePer}).`)); savePer = timeStep; }
  const steps = (finalTime - initialTime) / timeStep;
  if (steps > MAX_INTEGRATION_STEPS) issues.push(issue("step_limit", `This run needs ${Math.round(steps)} integration steps; the limit is ${MAX_INTEGRATION_STEPS}. Use a larger TIME STEP or a shorter window.`));
  const saveEvery = Math.max(1, Math.round(savePer / timeStep));
  if (Math.abs(saveEvery * timeStep - savePer) > 1e-9) issues.push(issue("invalid_save_period", `SAVEPER (${savePer}) must be a whole multiple of TIME STEP (${timeStep}).`));
  if (steps < 1 || Math.abs(Math.round(steps) - steps) > 1e-9) issues.push(issue("invalid_time_range", `FINAL TIME − INITIAL TIME (${finalTime - initialTime}) must be a whole multiple of TIME STEP (${timeStep}).`));
  const savedPoints = Math.ceil(Math.round(steps) / saveEvery) + 1;
  if (savedPoints > MAX_SAVED_POINTS) issues.push(issue("step_limit", `This run saves ${savedPoints} points; the limit is ${MAX_SAVED_POINTS}. Use a larger SAVEPER.`));
  return {
    settings: { initialTime, finalTime, timeStep, savePer, ...(settings.timeUnit?.trim() ? { timeUnit: settings.timeUnit.trim() } : {}), ...(settings.allowNegativeStocks !== undefined ? { allowNegativeStocks: settings.allowNegativeStocks } : {}) },
    issues,
  };
}

function detectCycle(ids: string[], dependencies: Map<string, string[]>): string[] | null {
  const state = new Map<string, "visiting" | "done">();
  const stack: string[] = [];
  function visit(id: string): string[] | null {
    const seen = state.get(id);
    if (seen === "done") return null;
    if (seen === "visiting") return stack.slice(stack.indexOf(id));
    state.set(id, "visiting");
    stack.push(id);
    for (const dependency of dependencies.get(id) ?? []) {
      const cycle = visit(dependency);
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(id, "done");
    return null;
  }
  for (const id of ids) {
    const cycle = visit(id);
    if (cycle) return cycle;
  }
  return null;
}

function topologicalOrder(ids: string[], dependencies: Map<string, string[]>): string[] {
  const order: string[] = [];
  const done = new Set<string>();
  function visit(id: string) {
    if (done.has(id)) return;
    done.add(id);
    for (const dependency of dependencies.get(id) ?? []) visit(dependency);
    order.push(id);
  }
  for (const id of ids) visit(id);
  return order;
}

export type CompileResult = { model: SimulationModel | null; issues: SimulationIssue[] };

/**
 * Compiles the canvas graph into a `SimulationModel`. Returns `model: null`
 * with at least one error issue when the model cannot run. Warnings are
 * returned alongside a runnable model.
 */
export function compileSimulationModel(nodes: GraphNode[], edges: GraphEdge[], settingsInput: Partial<SimulationSettings> = {}, variation: SimulationVariation = {}): CompileResult {
  const { settings, issues: settingIssues } = normalizeSettings(settingsInput);
  const issues: SimulationIssue[] = [...settingIssues];
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const stockNodes = nodes.filter((node) => node.kind === "stock");
  const equationNodes = nodes.filter((node) => node.kind === "variable" || node.kind === "flow");
  const flowEdges = edges.filter((edge) => edge.kind === "flow");

  // Names: every simulated element needs a unique, non-empty simulation name.
  const labels = new Map<string, { id: string; label: string; nodeIds: string[]; linkIds: string[] }>();
  function registerName(id: string, kind: string, label: string | undefined, target: { nodeIds: string[]; linkIds: string[] }) {
    const trimmed = label?.trim() ?? "";
    if (!trimmed) { issues.push(issue("missing_name", `${kind === "flow" ? "Each flow" : `This ${kind}`} needs a name before the model can run.`, target)); return; }
    const normalized = normalizeIdentifier(trimmed);
    const previous = labels.get(normalized);
    if (previous && previous.id !== id) issues.push(issue("duplicate_name", `“${trimmed}” uses the same simulation name as “${previous.label}”. Give each element a unique name.`, { nodeIds: [...target.nodeIds, ...previous.nodeIds], linkIds: [...target.linkIds, ...previous.linkIds] }));
    else labels.set(normalized, { id, label: trimmed, ...target });
  }
  for (const node of [...stockNodes, ...equationNodes]) registerName(node.id, node.kind, node.label, { nodeIds: [node.id], linkIds: [] });
  for (const edge of flowEdges) registerName(edge.id, "flow", edge.label, { nodeIds: [], linkIds: [edge.id] });

  if (!stockNodes.length) issues.push(issue("missing_stock", "Add at least one stock before running an SFD simulation."));

  const stocks: SimStock[] = [];
  for (const node of stockNodes) {
    const initialValue = parseNumeric(node.initialValue) ?? parseNumeric(node.value);
    if (initialValue === null) issues.push(issue("missing_initial_value", `${node.label.trim() || "This stock"} needs an initial value, such as 100.`, { nodeIds: [node.id], variableId: node.id }));
    stocks.push({ id: node.id, name: normalizeIdentifier(node.id), label: node.label.trim(), initialValue: initialValue ?? 0, ...(node.units?.trim() ? { units: node.units.trim() } : {}), inflows: [], outflows: [] });
  }
  const stockById = new Map(stocks.map((stock) => [stock.id, stock]));

  // Flow structure: legacy flow nodes attach through causal-style edges; flow-tool edges connect stocks and clouds directly.
  // A rate declared in another time unit is scaled into the model's when it changes a stock.
  const rateScale = (units: string | undefined) => { try { return timeScaleFactor(units, settings.timeUnit) ?? 1; } catch { return 1; } };
  for (const edge of edges) {
    const source = nodeMap.get(edge.from);
    const target = nodeMap.get(edge.to);
    if (source?.kind === "flow" && target?.kind === "stock") stockById.get(target.id)?.inflows.push({ id: source.id, scale: rateScale(source.units) });
    if (source?.kind === "stock" && target?.kind === "flow") stockById.get(source.id)?.outflows.push({ id: target.id, scale: rateScale(target.units) });
  }
  for (const edge of flowEdges) {
    const source = nodeMap.get(edge.from);
    const target = nodeMap.get(edge.to);
    const label = edge.label?.trim() || "This flow";
    if (!canCreateFlowConnection(source, target)) {
      issues.push(issue("invalid_stock_flow", `${label} must connect a stock to a stock or cloud.`, { linkIds: [edge.id], nodeIds: [edge.from, edge.to].filter((id) => nodeMap.has(id)), variableId: edge.id }));
      continue;
    }
    if (source?.kind === "stock") stockById.get(source.id)?.outflows.push({ id: edge.id, scale: rateScale(edge.units) });
    if (target?.kind === "stock") stockById.get(target.id)?.inflows.push({ id: edge.id, scale: rateScale(edge.units) });
  }

  // Equations: flow edges, flow nodes, and variables. Constants are numeric-only variables.
  type Source = { id: string; label: string; role: SimEquationRole; expression: string; nodeIds: string[]; linkIds: string[]; units?: string };
  const sources: Source[] = [];
  for (const node of equationNodes) {
    const expression = node.equation?.trim() || node.value?.replace(/,/g, "").trim() || "";
    if (!expression) { issues.push(issue("missing_equation", `${node.label.trim() || "This element"} needs an equation, such as 10 or demand * 0.2.`, { nodeIds: [node.id], variableId: node.id })); continue; }
    const role: SimEquationRole = node.kind === "flow" ? "flow" : parseNumeric(expression) !== null ? "constant" : "auxiliary";
    sources.push({ id: node.id, label: node.label.trim(), role, expression, nodeIds: [node.id], linkIds: [], ...(node.units?.trim() ? { units: node.units.trim() } : {}) });
  }
  for (const edge of flowEdges) {
    const expression = edge.equation?.trim() ?? "";
    if (!expression) { issues.push(issue("missing_equation", `${edge.label?.trim() || "This flow"} needs a rate equation, such as 10 or demand * 0.2.`, { linkIds: [edge.id], variableId: edge.id })); continue; }
    sources.push({ id: edge.id, label: edge.label?.trim() || "Flow", role: "flow", expression, nodeIds: [], linkIds: [edge.id], ...(edge.units?.trim() ? { units: edge.units.trim() } : {}) });
  }

  const aliases = new Map<string, string>();
  for (const stock of stocks) { aliases.set(normalizeIdentifier(stock.id), stock.id); aliases.set(normalizeIdentifier(stock.label), stock.id); }
  for (const source of sources) { aliases.set(normalizeIdentifier(source.id), source.id); aliases.set(normalizeIdentifier(source.label), source.id); }

  // A stock's own INTEG equation (Vensim: Stock = INTEG(net rate, initial)) is evaluated after every rate each step.
  for (const node of stockNodes) {
    const expression = node.equation?.trim();
    if (!expression) continue;
    const stock = stockById.get(node.id)!;
    try {
      const tree = parseExpression(expression);
      const unknown = expressionReferences(tree).filter((name) => !BUILTIN_IDENTIFIERS.has(name) && !aliases.has(name));
      if (unknown.length) issues.push(issue("unknown_variable", `${stock.label}: unknown variable “${unknown[0]}” in its INTEG equation.`, { nodeIds: [node.id], variableId: node.id, equation: expression }));
      // The INTEG box sums rates; level functions keep state that only a flow or variable can carry.
      if (hasStatefulCall(tree)) issues.push(issue("unsupported_function", `${stock.label}: put DELAY or SMOOTH in a flow or variable, not in the stock's INTEG equation.`, { nodeIds: [node.id], variableId: node.id, equation: expression }));
      stock.netEquation = { expression, tree };
    } catch (error) {
      const code: SimulationIssueCode = error instanceof EquationError && error.code === "unsupported_function" ? "unsupported_function" : "invalid_equation";
      issues.push(issue(code, `${stock.label}: ${error instanceof Error ? error.message : "Invalid equation"} in its INTEG equation.`, { nodeIds: [node.id], variableId: node.id, equation: expression }));
    }
  }

  const equations: SimEquation[] = [];
  for (const source of sources) {
    let tree: Expression;
    try { tree = parseExpression(source.expression); }
    catch (error) {
      const code: SimulationIssueCode = error instanceof EquationError && error.code === "unsupported_function" ? "unsupported_function" : "invalid_equation";
      issues.push(issue(code, `${source.label}: ${error instanceof Error ? error.message : "Invalid equation"}.`, { nodeIds: source.nodeIds, linkIds: source.linkIds, variableId: source.id, equation: source.expression }));
      continue;
    }
    const references = expressionReferences(tree).filter((name) => !BUILTIN_IDENTIFIERS.has(name));
    const unknown = references.filter((name) => !aliases.has(name));
    if (unknown.length) issues.push(issue("unknown_variable", `${source.label}: unknown variable “${unknown[0]}”.`, { nodeIds: source.nodeIds, linkIds: source.linkIds, variableId: source.id, equation: source.expression }));
    equations.push({ ...source, name: normalizeIdentifier(source.id), tree, references, stateReferences: stateInputReferences(tree) });
  }

  // Same-step dependencies exclude stocks (state) and level-function inputs (state).
  const equationIds = new Set(equations.map((equation) => equation.id));
  const toEquationIds = (names: string[]) => [...new Set(names.map((name) => aliases.get(name)).filter((id): id is string => Boolean(id) && equationIds.has(id!)))];
  const fullDependencies = new Map(equations.map((equation) => [equation.id, toEquationIds(equation.references)]));
  const algebraicDependencies = new Map(equations.map((equation) => [equation.id, toEquationIds(immediateReferences(equation.tree).filter((name) => !BUILTIN_IDENTIFIERS.has(name)))]));
  const ids = equations.map((equation) => equation.id);
  const cycle = detectCycle(ids, algebraicDependencies);
  if (cycle) {
    const labelOf = (id: string) => equations.find((equation) => equation.id === id)?.label ?? id;
    issues.push(issue("circular_dependency", `Circular dependency: ${cycle.map(labelOf).join(" → ")} → ${labelOf(cycle[0])} depend on each other within one time step. Put a stock or a delay in the loop.`, {
      nodeIds: cycle.flatMap((id) => equations.find((equation) => equation.id === id)?.nodeIds ?? []),
      linkIds: cycle.flatMap((id) => equations.find((equation) => equation.id === id)?.linkIds ?? []),
    }));
  }
  // Prefer an order that also respects level-function inputs so their initial values read a computed input.
  const order = cycle ? [] : detectCycle(ids, fullDependencies) ? topologicalOrder(ids, algebraicDependencies) : topologicalOrder(ids, fullDependencies);
  const byId = new Map(equations.map((equation) => [equation.id, equation]));
  const orderedEquations = order.map((id) => byId.get(id)!);

  // Parameters and delays.
  const parameters: SimParameter[] = equations.filter((equation) => equation.role === "constant").map((equation) => ({ id: equation.id, label: equation.label, value: parseNumeric(equation.expression) ?? 0, ...(equation.units ? { units: equation.units } : {}) }));
  const delayTimeIds = new Set(equations.flatMap((equation) => toEquationIds(delayTimeReferences(equation.tree))));
  for (const equation of equations) {
    if (!delayTimeIds.has(equation.id) || equation.role !== "constant") continue;
    const scale = rateScale(equation.units);
    if (scale !== 1) equation.delayTimeScale = scale;
  }
  const delays = parameters.filter((parameter) => delayTimeIds.has(parameter.id) || DELAY_NAME.test(parameter.label));

  // Variation overrides.
  const overrides: Record<string, number> = {};
  const applyOverride = (id: string | undefined, value: number | undefined, kind: "parameter" | "delay") => {
    if (id === undefined && value === undefined) return;
    if (!id || typeof value !== "number" || !Number.isFinite(value)) { issues.push(issue("unknown_parameter", `Choose a ${kind} and a numeric value to vary.`)); return; }
    const target = nodeMap.get(id);
    if (!target || target.kind !== "variable" || !parameters.some((parameter) => parameter.id === id)) { issues.push(issue("unknown_parameter", `${target?.label?.trim() || id} is not a variable with a constant value that can be varied in this run.`, { nodeIds: target ? [id] : [] })); return; }
    if (kind === "delay" && !delays.some((delay) => delay.id === id)) { issues.push(issue("unknown_parameter", `${target.label} is not a delay parameter.`, { nodeIds: [id] })); return; }
    if (kind === "delay" && value <= 0) { issues.push(issue("delay_nonpositive", `${target.label.trim()} must be greater than zero (got ${value}).`, { nodeIds: [id], variableId: id })); return; }
    overrides[id] = value;
  };
  applyOverride(variation.parameterId, variation.parameterValue, "parameter");
  applyOverride(variation.delayId, variation.delayValue, "delay");
  for (const [id, value] of Object.entries(variation.parameterOverrides ?? {})) applyOverride(id, value, "parameter");
  const variationCount = Number(variation.parameterId !== undefined || variation.parameterValue !== undefined)
    + Number(variation.delayId !== undefined || variation.delayValue !== undefined) + Number(variation.globalDelay !== undefined && variation.globalDelay !== 0);
  if (variationCount > 1) issues.push(issue("invalid_argument", "Vary only one parameter or delay per comparison run."));
  if (variation.globalDelay !== undefined && (!Number.isFinite(variation.globalDelay) || variation.globalDelay < 0)) issues.push(issue("invalid_argument", "Global delay must be finite and nonnegative."));
  const globalDelay = typeof variation.globalDelay === "number" && Number.isFinite(variation.globalDelay) ? Math.max(0, variation.globalDelay) : 0;

  // Units block a run only on errors; incomplete units are warnings.
  const unitIssues = checkModelDimensions(nodes, edges, settings.timeUnit);
  const warnings: SimulationIssue[] = [];
  for (const unitIssue of unitIssues) {
    const converted = issue("units_invalid", unitIssue.message, { nodeIds: unitIssue.nodeIds, linkIds: unitIssue.linkIds }, unitIssue.severity);
    (unitIssue.severity === "error" ? issues : warnings).push(converted);
  }

  const structuralWarnings = structureWarnings(nodes, stocks, equations);
  const errors = issues.filter((entry) => entry.severity === "error");
  if (errors.length) return { model: null, issues: dedupe([...issues, ...warnings, ...structuralWarnings]) };

  const model: SimulationModel = {
    settings,
    stocks,
    equations: orderedEquations,
    parameters,
    delays,
    dependencies: Object.fromEntries(algebraicDependencies),
    overrides,
    variation,
    globalDelay,
    warnings: dedupe([...issues, ...warnings, ...structuralWarnings]),
  };
  return { model, issues: model.warnings };
}

function structureWarnings(nodes: GraphNode[], stocks: SimStock[], equations: SimEquation[]): SimulationIssue[] {
  const warnings: SimulationIssue[] = [];
  const flowNodes = nodes.filter((node) => node.kind === "flow");
  const connectedFlowIds = new Set(stocks.flatMap((stock) => [...stock.inflows, ...stock.outflows].map((flow) => flow.id)));
  const hasFlows = equations.some((equation) => equation.role === "flow");
  if (!hasFlows) warnings.push(issue("invalid_stock_flow", "Add a flow and connect it to a stock to see the level change over time.", {}, "warning"));
  for (const flow of flowNodes) {
    if (!connectedFlowIds.has(flow.id)) warnings.push(issue("invalid_stock_flow", `${flow.label} is not connected to a stock, so it will not change a level.`, { nodeIds: [flow.id] }, "warning"));
  }
  for (const stock of stocks) {
    if (!stock.netEquation && !stock.inflows.length && !stock.outflows.length) warnings.push(issue("invalid_stock_flow", `${stock.label} has no connected flow, so it will remain flat.`, { nodeIds: [stock.id] }, "warning"));
  }
  return warnings;
}

function dedupe(issues: SimulationIssue[]) {
  const seen = new Set<string>();
  return issues.filter((entry) => {
    const key = `${entry.code}|${entry.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Constants and delay-time candidates for the run controls, tolerant of an
 * incomplete model: a variable whose equation (or value) is a plain number is
 * a parameter; it is a delay when a level-based function reads it as a delay
 * time or its name says so.
 */
export function listSimulationParameters(nodes: GraphNode[], edges: GraphEdge[]): { parameters: SimParameter[]; delays: SimParameter[] } {
  const aliases = new Map<string, string>();
  for (const node of nodes) { aliases.set(normalizeIdentifier(node.id), node.id); aliases.set(normalizeIdentifier(node.label), node.id); }
  const parameters: SimParameter[] = [];
  for (const node of nodes) {
    if (node.kind !== "variable") continue;
    const expression = node.equation?.trim() || node.value?.replace(/,/g, "").trim() || "";
    const value = parseNumeric(expression);
    if (value === null) continue;
    parameters.push({ id: node.id, label: node.label.trim(), value, ...(node.units?.trim() ? { units: node.units.trim() } : {}) });
  }
  const delayTimeIds = new Set<string>();
  const expressions = [...nodes.map((node) => node.equation ?? ""), ...edges.map((edge) => edge.equation ?? "")];
  for (const expression of expressions) {
    if (!expression.trim()) continue;
    try { for (const name of delayTimeReferences(parseExpression(expression))) { const id = aliases.get(name); if (id) delayTimeIds.add(id); } }
    catch { /* an invalid equation is reported by diagnostics, not here */ }
  }
  // Delays read by a delay function come first so the run control defaults to the one that shapes the dynamics.
  const delays = parameters.filter((parameter) => delayTimeIds.has(parameter.id) || DELAY_NAME.test(parameter.label))
    .sort((left, right) => Number(delayTimeIds.has(right.id)) - Number(delayTimeIds.has(left.id)));
  return { parameters, delays };
}
