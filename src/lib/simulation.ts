import type { GraphEdge, GraphNode } from "@/lib/demo-model";

export type SimulationPoint = {
  time: number;
  values: Record<string, number>;
};

export type SimulationSeries = {
  id: string;
  label: string;
  kind: "stock" | "flow";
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

function normalizeIdentifier(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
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
    if (["<=", ">=", "<>", "=="].includes(twoCharacterOperator)) {
      tokens.push({ kind: "operator", value: twoCharacterOperator === "==" ? "=" : twoCharacterOperator });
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

/**
 * Runs a deterministic Euler integration for a stock-and-flow diagram.
 *
 * SFD convention in this editor:
 * - A `flow → stock` connection is an inflow and adds the evaluated rate.
 * - A `stock → flow` connection is an outflow and subtracts the evaluated rate.
 * - Other arrows are causal links and make named values available to formulas,
 *   but do not directly change a stock.
 */
export function simulateModel(nodes: GraphNode[], edges: GraphEdge[], steps = 24, timeStep = 1, options: SimulationOptions = {}): SimulationResult {
  const stockNodes = nodes.filter((node) => node.kind === "stock");
  const flowNodes = nodes.filter((node) => node.kind === "flow");
  const safeSteps = Math.min(240, Math.max(1, Math.round(steps)));
  const safeTimeStep = Number.isFinite(timeStep) && timeStep > 0 ? timeStep : 1;

  if (!stockNodes.length) return emptyResult(["Add at least one stock before running an SFD simulation."]);

  const warnings: string[] = [];
  const errors = new Set<string>();
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const currentStocks = new Map<string, number>();
  const staticValues = new Map<string, number>();

  for (const node of nodes) {
    const numericValue = parseNumeric(node.value);
    if (numericValue !== null) addNodeValues(staticValues, node, numericValue);
  }
  const parameter = options.parameterId ? nodes.find((node) => node.id === options.parameterId) : undefined;
  if (parameter && parameter.kind === "variable" && typeof options.parameterValue === "number" && Number.isFinite(options.parameterValue)) {
    addNodeValues(staticValues, parameter, options.parameterValue);
  }
  const delay = typeof options.delay === "number" && Number.isFinite(options.delay) ? Math.max(0, Math.min(240, options.delay)) : 0;
  const delaySteps = Math.round(delay / safeTimeStep);
  const delayedFlowHistory = new Map<string, number[]>();
  if (delay > 0) warnings.push(`Flow effects are delayed by ${delay} time unit${delay === 1 ? "" : "s"}.`);
  for (const node of stockNodes) {
    const initialValue = parseNumeric(node.initialValue);
    const legacyValue = parseNumeric(node.value);
    const initial = initialValue ?? legacyValue ?? 0;
    if (initialValue === null && legacyValue === null) warnings.push(`${node.label} starts at 0 because it has no initial value.`);
    currentStocks.set(node.id, initial);
  }

  const inflows = new Map<string, string[]>();
  const outflows = new Map<string, string[]>();
  for (const stock of stockNodes) {
    inflows.set(stock.id, []);
    outflows.set(stock.id, []);
  }
  for (const edge of edges) {
    const source = nodeMap.get(edge.from);
    const target = nodeMap.get(edge.to);
    if (source?.kind === "flow" && target?.kind === "stock") inflows.get(target.id)?.push(source.id);
    else if (source?.kind === "stock" && target?.kind === "flow") outflows.get(source.id)?.push(target.id);
  }

  if (!flowNodes.length) warnings.push("Add a flow and connect it to a stock to change stock levels over time.");
  const connectedFlowIds = new Set([...inflows.values(), ...outflows.values()].flat());
  const connectedStockIds = new Set([...inflows.keys()].filter((id) => (inflows.get(id)?.length ?? 0) > 0 || (outflows.get(id)?.length ?? 0) > 0));
  for (const flow of flowNodes) {
    if (!connectedFlowIds.has(flow.id)) warnings.push(`${flow.label} is not connected to a stock, so it will not change a level.`);
  }
  for (const stock of stockNodes) {
    if (!connectedStockIds.has(stock.id)) warnings.push(`${stock.label} has no connected flows, so it will remain flat.`);
  }
  if (flowNodes.length && !connectedFlowIds.size) warnings.push("Connect flows to stocks with the arrow tool: flow → stock adds, stock → flow subtracts.");

  const points: SimulationPoint[] = [];
  const flowValuesAtPoint: Array<Map<string, number>> = [];

  function evaluateFlows(time: number) {
    const values = new Map(staticValues);
    values.set("time", time);
    values.set("dt", safeTimeStep);
    values.set("time_step", safeTimeStep);
    for (const node of stockNodes) addNodeValues(values, node, currentStocks.get(node.id) ?? 0);

    const flowValues = new Map<string, number>();
    for (const flow of flowNodes) {
      const expression = flow.equation?.trim() || flow.value?.trim();
      if (!expression) {
        errors.add(`${flow.label} needs a numeric equation, such as 10 or adoption * 0.2.`);
        flowValues.set(flow.id, 0);
        addNodeValues(values, flow, 0);
        continue;
      }
      try {
        const result = evaluateExpression(expression, values);
        flowValues.set(flow.id, result);
        addNodeValues(values, flow, result);
      } catch (error) {
        errors.add(`${flow.label}: ${error instanceof Error ? error.message : "equation could not be evaluated"}.`);
        flowValues.set(flow.id, 0);
        addNodeValues(values, flow, 0);
      }
    }
    return { values, flowValues };
  }

  for (let step = 0; step <= safeSteps; step += 1) {
    const time = step * safeTimeStep;
    const { values, flowValues } = evaluateFlows(time);
    points.push({
      time,
      values: Object.fromEntries([...values.entries()].filter(([key]) => key !== "dt" && key !== "time_step")),
    });
    const appliedFlowValues = new Map<string, number>();
    for (const [flowId, flowValue] of flowValues) {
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
      currentStocks.set(stock.id, (currentStocks.get(stock.id) ?? 0) + (inflow - outflow) * safeTimeStep);
    }
  }

  const stockSeries: SimulationSeries[] = stockNodes.map((node) => ({
    id: node.id,
    label: node.label,
    kind: "stock",
    values: points.map((point) => point.values[normalizeIdentifier(node.id)] ?? point.values[normalizeIdentifier(node.label)] ?? 0),
  }));
  const flowSeries: SimulationSeries[] = flowNodes.map((node) => ({
    id: node.id,
    label: node.label,
    kind: "flow",
    values: flowValuesAtPoint.map((flowValues) => flowValues.get(node.id) ?? 0),
  }));
  const primarySeries = stockSeries[0]?.values ?? [];
  const initialUsers = primarySeries[0] ?? 0;
  const finalUsers = primarySeries.at(-1) ?? initialUsers;
  const peakUsers = primarySeries.length ? Math.max(...primarySeries) : initialUsers;

  return {
    points,
    series: [...stockSeries, ...flowSeries],
    initialUsers,
    finalUsers,
    peakUsers,
    netChange: finalUsers - initialUsers,
    timeStep: safeTimeStep,
    duration: safeSteps * safeTimeStep,
    warnings: [...new Set(warnings)],
    errors: [...errors],
  };
}
