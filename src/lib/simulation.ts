import { canCreateFlowConnection, type GraphEdge, type GraphNode } from "@/lib/demo-model";

export type SimulationPoint = {
  time: number;
  values: Record<string, number>;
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
};

export type SimulationResult = {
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

type Token =
  | { kind: "number"; value: number }
  | { kind: "identifier" | "operator"; value: string }
  | { kind: "leftParen" | "rightParen" | "comma" };

const OPERATOR_PRECEDENCE: Record<string, number> = {
  "<": 1,
  ">": 1,
  "<=": 1,
  ">=": 1,
  "=": 1,
  "<>": 1,
  "+": 2,
  "-": 2,
  "*": 3,
  "/": 3,
  "^": 4,
};

export function normalizeIdentifier(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
}

const BUILTIN_IDENTIFIERS = new Set(["time", "dt", "time_step"]);

export type ExpressionCheck =
  | { ok: true; references: string[] }
  | { ok: false; error: string; references: string[]; unknownReferences: string[] };

/**
 * Statically checks an equation without running the model: reports syntax
 * problems and any referenced name that is not in `knownNames`. Values are
 * not evaluated, so a valid equation with a runtime issue (division by zero)
 * still passes here and is reported by the simulation run instead.
 */
export function checkExpression(expression: string, knownNames: Iterable<string>): ExpressionCheck {
  const known = new Set([...knownNames].map(normalizeIdentifier));
  let tokens: Token[];
  try {
    tokens = tokenize(expression.replace(/[×·]/g, "*").replace(/[÷]/g, "/").replace(/[−–—]/g, "-"));
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Equation could not be read", references: [], unknownReferences: [] };
  }
  const references: string[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.kind !== "identifier" || tokens[index + 1]?.kind === "leftParen") continue;
    const name = normalizeIdentifier(token.value);
    if (!BUILTIN_IDENTIFIERS.has(name) && !references.includes(name)) references.push(name);
  }
  const unknownReferences = references.filter((name) => !known.has(name));
  if (!tokens.length) return { ok: false, error: "Expression is empty", references, unknownReferences };

  // Evaluate against neutral values so parse errors surface without needing real data.
  const values = new Map<string, number>([["time", 0], ["dt", 1], ["time_step", 1]]);
  for (const name of references) values.set(name, 1);
  try {
    evaluateExpression(expression, values);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Equation could not be read";
    // Runtime-only failures are not syntax problems for a static check.
    if (!/division by zero|non-finite|LOOKUP/i.test(message)) return { ok: false, error: message, references, unknownReferences };
  }
  if (unknownReferences.length) {
    return { ok: false, error: `Unknown variable “${unknownReferences[0]}”`, references, unknownReferences };
  }
  return { ok: true, references };
}

function tokenize(expression: string) {
  const tokens: Token[] = [];
  let index = 0;

  while (index < expression.length) {
    const character = expression[index];
    if (/\s/.test(character)) {
      index += 1;
      continue;
    }

    const numberMatch = expression.slice(index).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i);
    if (numberMatch) {
      const value = Number(numberMatch[0]);
      if (!Number.isFinite(value)) throw new Error("Number is outside the supported range");
      tokens.push({ kind: "number", value });
      index += numberMatch[0].length;
      continue;
    }

    const identifierMatch = expression.slice(index).match(/^[a-zA-Z_][a-zA-Z0-9_]*/);
    if (identifierMatch) {
      tokens.push({ kind: "identifier", value: identifierMatch[0] });
      index += identifierMatch[0].length;
      continue;
    }

    const twoCharacterOperator = expression.slice(index, index + 2);
    if (["<=", ">=", "<>", "!=", "=="].includes(twoCharacterOperator)) {
      tokens.push({ kind: "operator", value: twoCharacterOperator === "==" ? "=" : twoCharacterOperator === "!=" ? "<>" : twoCharacterOperator });
      index += 2;
      continue;
    }
    if (Object.hasOwn(OPERATOR_PRECEDENCE, character)) {
      tokens.push({ kind: "operator", value: character });
      index += 1;
      continue;
    }
    if (character === "(") tokens.push({ kind: "leftParen" });
    else if (character === ")") tokens.push({ kind: "rightParen" });
    else if (character === ",") tokens.push({ kind: "comma" });
    else throw new Error(`Unsupported character “${character}”`);
    index += 1;
  }

  return tokens;
}

function evaluateExpression(expression: string, values: Map<string, number>) {
  const tokens = tokenize(expression.replace(/[×·]/g, "*").replace(/[÷]/g, "/").replace(/[−–—]/g, "-"));
  let cursor = 0;

  function peek() {
    return tokens[cursor];
  }

  function consume() {
    const token = tokens[cursor];
    cursor += 1;
    return token;
  }

  function expect(kind: Token["kind"]) {
    const token = consume();
    if (!token || token.kind !== kind) throw new Error("Unexpected end of expression");
    return token;
  }

  function applyFunction(name: string, args: number[]) {
    const normalizedName = name.toLowerCase();
    if (normalizedName === "min" && args.length > 0) return Math.min(...args);
    if (normalizedName === "max" && args.length > 0) return Math.max(...args);
    if (normalizedName === "abs" && args.length === 1) return Math.abs(args[0]);
    if (normalizedName === "sqrt" && args.length === 1) return Math.sqrt(args[0]);
    if ((normalizedName === "ln" || normalizedName === "log") && args.length === 1) return Math.log(args[0]);
    if (normalizedName === "exp" && args.length === 1) return Math.exp(args[0]);
    if (normalizedName === "sin" && args.length === 1) return Math.sin(args[0]);
    if (normalizedName === "cos" && args.length === 1) return Math.cos(args[0]);
    if (normalizedName === "tan" && args.length === 1) return Math.tan(args[0]);
    if (normalizedName === "if" && args.length === 3) return args[0] !== 0 ? args[1] : args[2];
    if (normalizedName === "step" && args.length === 2) return (values.get("time") ?? 0) >= args[1] ? args[0] : 0;
    if (normalizedName === "ramp" && args.length >= 1 && args.length <= 2) {
      const start = args[1] ?? 0;
      return Math.max(0, (values.get("time") ?? 0) - start) * args[0];
    }
    if (normalizedName === "lookup" && args.length >= 5) {
      const target = args[0];
      const pairs = args.slice(1);
      if (pairs.length % 2 !== 0) throw new Error("LOOKUP needs matching x and y values");
      const midpoint = pairs.length / 2;
      const xs = pairs.slice(0, midpoint);
      const ys = pairs.slice(midpoint);
      for (let index = 1; index < xs.length; index += 1) {
        if (xs[index - 1] >= xs[index]) throw new Error("LOOKUP x values must increase");
      }
      if (target <= xs[0]) return ys[0];
      if (target >= xs.at(-1)!) return ys.at(-1)!;
      for (let index = 0; index < xs.length - 1; index += 1) {
        if (target <= xs[index + 1]) {
          const proportion = (target - xs[index]) / (xs[index + 1] - xs[index]);
          return ys[index] + proportion * (ys[index + 1] - ys[index]);
        }
      }
    }
    throw new Error(`Unsupported function or argument count: ${name}`);
  }

  function parsePrimary(): number {
    const token = peek();
    if (!token) throw new Error("Expected a value");
    if (token.kind === "operator" && (token.value === "+" || token.value === "-")) {
      consume();
      const value = parsePrimary();
      return token.value === "-" ? -value : value;
    }
    if (token.kind === "number") {
      consume();
      return token.value;
    }
    if (token.kind === "leftParen") {
      consume();
      const value = parseBinary(0);
      expect("rightParen");
      return value;
    }
    if (token.kind === "identifier") {
      consume();
      if (peek()?.kind !== "leftParen") {
        const key = normalizeIdentifier(token.value);
        const value = values.get(key);
        if (value === undefined) throw new Error(`Unknown variable “${token.value}”`);
        return value;
      }
      consume();
      const args: number[] = [];
      if (peek()?.kind !== "rightParen") {
        while (true) {
          args.push(parseBinary(0));
          if (peek()?.kind !== "comma") break;
          consume();
        }
      }
      expect("rightParen");
      return applyFunction(token.value, args);
    }
    throw new Error("Expected a number or variable");
  }

  function applyOperator(operator: string, left: number, right: number) {
    if (operator === "+") return left + right;
    if (operator === "-") return left - right;
    if (operator === "*") return left * right;
    if (operator === "/") {
      if (right === 0) throw new Error("Division by zero");
      return left / right;
    }
    if (operator === "^") return left ** right;
    if (operator === "<") return left < right ? 1 : 0;
    if (operator === ">") return left > right ? 1 : 0;
    if (operator === "<=") return left <= right ? 1 : 0;
    if (operator === ">=") return left >= right ? 1 : 0;
    if (operator === "=") return left === right ? 1 : 0;
    if (operator === "<>") return left !== right ? 1 : 0;
    throw new Error(`Unsupported operator “${operator}”`);
  }

  function parseBinary(minPrecedence: number): number {
    let left = parsePrimary();
    while (true) {
      const token = peek();
      if (!token || token.kind !== "operator") break;
      const precedence = OPERATOR_PRECEDENCE[token.value];
      if (precedence === undefined || precedence < minPrecedence) break;
      consume();
      const right = parseBinary(token.value === "^" ? precedence : precedence + 1);
      left = applyOperator(token.value, left, right);
    }
    return left;
  }

  if (!tokens.length) throw new Error("Expression is empty");
  const result = parseBinary(0);
  if (cursor < tokens.length) throw new Error("Expression has an unexpected token");
  if (!Number.isFinite(result)) throw new Error("Expression returned a non-finite value");
  return result;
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

function emptyResult(errors: string[] = [], warnings: string[] = []): SimulationResult {
  return {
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

  const equationIds = new Set(equationNodes.map((node) => node.id));
  const dependencies = new Map<string, string[]>(equationNodes.map((node) => [node.id, []]));
  for (const edge of edges) {
    if (!equationIds.has(edge.to) || !equationIds.has(edge.from)) continue;
    if (!nodeMap.has(edge.from) || !nodeMap.has(edge.to) || edge.from === edge.to) continue;
    dependencies.get(edge.to)?.push(edge.from);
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
  for (const node of equationNodes) visit(node.id);

  return { errors: [...new Set(errors)], stockNodes, equationNodes, flowEdges, dependencies, sortedIds };
}

/**
 * Runs the local Simfella-style simulation: validate first, evaluate equations
 * in dependency order, then update each stock with deterministic Euler steps.
 * A flow → stock connection adds to a stock; a stock → flow connection drains it.
 * Flow-tool connections store the rate on the edge while keeping the canvas free
 * of a separate flow node, like a conventional stock-and-flow diagram.
 */
export function simulateModel(nodes: GraphNode[], edges: GraphEdge[], steps = 24, timeStep = 1, options: SimulationOptions = {}): SimulationResult {
  const safeSteps = Math.min(240, Math.max(1, Math.round(steps)));
  const safeTimeStep = Number.isFinite(timeStep) && timeStep > 0 ? timeStep : 1;
  const validation = validateSimulationModel(nodes, edges);
  if (validation.errors.length) return emptyResult(validation.errors);

  const { stockNodes, equationNodes, flowEdges, sortedIds } = validation;
  const flowNodes = nodes.filter((node) => node.kind === "flow");
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const warnings: string[] = [];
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
    for (const edge of flowEdges) {
      const expression = edge.equation?.trim() || "";
      try {
        const value = evaluateExpression(expression, values);
        addNodeValues(values, { id: edge.id, label: edge.label ?? "Flow", kind: "flow", x: 0, y: 0, detail: "" }, value);
        flowValues.set(edge.id, value);
      } catch (error) {
        const detail = error instanceof Error ? error.message : "equation could not be evaluated";
        throw new Error(`${edge.label || "Flow"}: ${detail} at time ${time}.`);
      }
    }
    return { values, flowValues };
  }

  for (let step = 0; step <= safeSteps; step += 1) {
    const time = step * safeTimeStep;
    let evaluated: ReturnType<typeof evaluateEquations>;
    try {
      evaluated = evaluateEquations(time);
    } catch (error) {
      return emptyResult([error instanceof Error ? error.message : "The model could not be evaluated."]);
    }
    points.push({
      time,
      values: Object.fromEntries([...evaluated.values.entries()].filter(([key]) => key !== "dt" && key !== "time_step")),
    });

    const appliedFlowValues = new Map<string, number>();
    for (const [flowId, flowValue] of evaluated.flowValues) {
      const history = delayedFlowHistory.get(flowId) ?? [];
      history.push(flowValue);
      delayedFlowHistory.set(flowId, history);
      appliedFlowValues.set(flowId, delaySteps > 0 && step < delaySteps ? 0 : history[Math.max(0, step - delaySteps)] ?? flowValue);
    }
    flowValuesAtPoint.push(appliedFlowValues);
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
