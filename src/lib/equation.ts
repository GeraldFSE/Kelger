/** Safe expression tree shared by evaluation and dimensional analysis; no eval. */
export type Expression = { kind: "number"; value: number } | { kind: "name"; name: string }
  | { kind: "binary"; op: string; left: Expression; right: Expression }
  /** `site` numbers each call within one parsed equation so stateful functions can keep per-call-site state. */
  | { kind: "call"; name: string; args: Expression[]; site: number };

export type EquationErrorCode = "empty" | "syntax" | "unsupported_function" | "unknown_variable" | "division_by_zero" | "nonfinite_result" | "invalid_argument";

/** Every parse or evaluation failure carries a code so the simulator can turn it into a structured diagnostic. */
export class EquationError extends Error {
  readonly code: EquationErrorCode;
  constructor(code: EquationErrorCode, message: string) {
    super(message);
    this.name = "EquationError";
    this.code = code;
  }
}

const PURE_FUNCTIONS = ["MIN", "MAX", "ABS", "SQRT", "LN", "LOG", "EXP", "SIN", "COS", "TAN", "POWER", "ZIDZ", "XIDZ", "IF", "IF_THEN_ELSE", "STEP", "PULSE", "PULSE_TRAIN", "RAMP", "LOOKUP"];
/**
 * Functions whose value depends on their own history (Vensim level-based
 * functions). The evaluator delegates them to an `EvaluationContext`; outside
 * a simulation they are rejected, because there is no state to read.
 */
export const STATEFUL_FUNCTIONS = ["DELAY1", "DELAY1I", "DELAY3", "DELAY3I", "DELAY_FIXED", "SMOOTH", "SMOOTHI", "SMOOTH3"] as const;
export type StatefulFunctionName = (typeof STATEFUL_FUNCTIONS)[number];
export const FUNCTIONS = [...PURE_FUNCTIONS, ...STATEFUL_FUNCTIONS];
const precedence: Record<string, number> = { "<": 1, ">": 1, "<=": 1, ">=": 1, "=": 1, "<>": 1, "+": 2, "-": 2, "*": 3, "/": 3, "^": 4 };

export function isStatefulFunction(name: string): name is StatefulFunctionName {
  return (STATEFUL_FUNCTIONS as readonly string[]).includes(name);
}

/** The Vensim spelling with spaces maps onto one identifier the tokenizer accepts. */
function normalizeSyntax(input: string) {
  let text = input.replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/[−–—]/g, "-")
    .replace(/\bIF\s+THEN\s+ELSE\b/gi, "IF_THEN_ELSE").replace(/\bTIME\s+STEP\b/gi, "TIME_STEP")
    .replace(/\bINITIAL\s+TIME\b/gi, "INITIAL_TIME").replace(/\bFINAL\s+TIME\b/gi, "FINAL_TIME")
    .replace(/\bPULSE\s+TRAIN\b/gi, "PULSE_TRAIN").replace(/\bDELAY\s+FIXED\b/gi, "DELAY_FIXED");
  // Vensim-style literal coordinate tables; the optional `[(x0,y0)-(x1,y1)]` chart-axis range Vensim writes first is accepted and ignored.
  text = text.replace(/WITH\s+LOOKUP\s*\(([^,]+),\s*\(\s*(?:\[\([^\]]*\)\]\s*,\s*)?((?:\([^()]+\)\s*,?\s*)+)\)\s*\)/gi, (_, inputExpression: string, table: string) => {
    const pairs = [...table.matchAll(/\(\s*([^,()]+)\s*,\s*([^,()]+)\s*\)/g)];
    if (pairs.length < 2) throw new EquationError("invalid_argument", "WITH LOOKUP needs at least two coordinate pairs");
    for (const pair of pairs) if (!Number.isFinite(Number(pair[1])) || !Number.isFinite(Number(pair[2]))) throw new EquationError("invalid_argument", "WITH LOOKUP coordinates must be numbers");
    return `LOOKUP(${inputExpression},${pairs.map((p) => p[1]).join(",")},${pairs.map((p) => p[2]).join(",")})`;
  });
  return text;
}

function arityAllowed(name: string, count: number) {
  switch (name) {
    case "MIN": case "MAX": return count >= 1;
    case "LOOKUP": return count >= 5 && count % 2 === 1;
    case "IF": case "IF_THEN_ELSE": case "XIDZ": return count === 3;
    case "RAMP": return count >= 1 && count <= 3;
    case "LOG": return count === 1 || count === 2;
    case "STEP": case "PULSE": case "POWER": case "ZIDZ": return count === 2;
    case "PULSE_TRAIN": return count === 4;
    case "DELAY1": case "DELAY3": case "SMOOTH": case "SMOOTH3": return count === 2 || count === 3;
    case "DELAY1I": case "DELAY3I": case "SMOOTHI": case "DELAY_FIXED": return count === 3;
    default: return count === 1;
  }
}

export function parseExpression(input: string): Expression {
  if (!input.trim()) throw new EquationError("empty", "Expression is empty");
  const text = normalizeSyntax(input);
  const tokens: string[] = [];
  // A run of words is one variable name; operators and parentheses delimit it.
  // Normalize spaces just like model labels, keeping legacy underscore equations valid.
  const pattern = /\s*(\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|[a-z_][a-z_0-9]*(?:\s+[a-z_0-9]+)*|<=|>=|<>|!=|==|[+\-*/^<>=(),])/iy;
  let position = 0;
  while (position < text.trimEnd().length) {
    pattern.lastIndex = position;
    const match = pattern.exec(text);
    if (!match) throw new EquationError("syntax", `Unsupported expression near “${text.slice(position, position + 15)}”`);
    tokens.push(match[1] === "==" ? "=" : match[1] === "!=" ? "<>" : match[1].replace(/\s+/g, "_"));
    position = pattern.lastIndex;
  }
  let cursor = 0;
  let site = 0;
  function expect(value: string) { if (tokens[cursor++] !== value) throw new EquationError("syntax", `Expected “${value}”`); }
  function primary(): Expression {
    const token = tokens[cursor++];
    if (!token) throw new EquationError("syntax", "Expected a value");
    if (token === "-" || token === "+") return { kind: "binary", op: token, left: { kind: "number", value: 0 }, right: binary(4) };
    if (token === "(") { const value = binary(0); expect(")"); return value; }
    if (/^[\d.]/.test(token)) {
      const value = Number(token);
      if (!Number.isFinite(value)) throw new EquationError("syntax", "Number is outside the supported range");
      return { kind: "number", value };
    }
    if (!/^[a-z_]/i.test(token)) throw new EquationError("syntax", "Expected a number or variable");
    if (tokens[cursor] !== "(") return { kind: "name", name: token.toLowerCase() };
    cursor++;
    const callSite = site++;
    const args: Expression[] = [];
    if (tokens[cursor] !== ")") {
      do { args.push(binary(0)); if (tokens[cursor] !== ",") break; cursor++; } while (true);
    }
    expect(")");
    const name = token.toUpperCase();
    if (!FUNCTIONS.includes(name) || !arityAllowed(name, args.length)) throw new EquationError("unsupported_function", `Unsupported function or argument count: ${name}`);
    return { kind: "call", name, args, site: callSite };
  }
  function binary(min: number): Expression {
    let left = primary();
    while (precedence[tokens[cursor]] !== undefined && precedence[tokens[cursor]] >= min) {
      const op = tokens[cursor++];
      left = { kind: "binary", op, left, right: binary(precedence[op] + (op === "^" ? 0 : 1)) };
    }
    return left;
  }
  const result = binary(0);
  if (cursor !== tokens.length) throw new EquationError("syntax", "Expression has an unexpected token");
  return result;
}

export function expressionReferences(tree: Expression): string[] {
  if (tree.kind === "number") return [];
  if (tree.kind === "name") return [tree.name];
  return [...new Set((tree.kind === "binary" ? [tree.left, tree.right] : tree.args).flatMap(expressionReferences))];
}

/**
 * References that only feed a stateful function's input (the first argument of
 * DELAY1/DELAY3/DELAY FIXED/SMOOTH). The function's output at time t comes
 * from its own state, not from the input at t, so these references do not
 * create a same-step (algebraic) dependency.
 */
export function stateInputReferences(tree: Expression): string[] {
  if (tree.kind === "number" || tree.kind === "name") return [];
  if (tree.kind === "binary") return [...new Set([...stateInputReferences(tree.left), ...stateInputReferences(tree.right)])];
  const nested = tree.args.flatMap(stateInputReferences);
  return [...new Set(isStatefulFunction(tree.name) ? [...expressionReferences(tree.args[0]), ...nested] : nested)];
}

/** References read in this step, preserving uses outside a delayed input. */
export function immediateReferences(tree: Expression): string[] {
  if (tree.kind === "number") return [];
  if (tree.kind === "name") return [tree.name];
  const children = tree.kind === "binary" ? [tree.left, tree.right]
    : isStatefulFunction(tree.name) ? tree.args.slice(1) : tree.args;
  return [...new Set(children.flatMap(immediateReferences))];
}

/** Everything a stateful function needs from the evaluator; args are lazy so the input can be probed safely. */
export type StatefulCall = {
  name: StatefulFunctionName;
  site: number;
  argCount: number;
  arg: (index: number) => number;
  /** The identifier when an argument is a bare name (so a delay time can be scaled by that constant's units). */
  argName: (index: number) => string | null;
};

export type EvaluationContext = {
  /** Called for every stateful function; must return the function's current output. */
  stateful?: (call: StatefulCall) => number;
};

function requireFinite(value: number) {
  if (!Number.isFinite(value)) throw new EquationError("nonfinite_result", "Expression returned a non-finite value");
  return value;
}

export function evaluateTree(tree: Expression, values: Map<string, number>, context: EvaluationContext = {}): number {
  const run = (node: Expression): number => {
    if (node.kind === "number") return node.value;
    if (node.kind === "name") {
      const value = values.get(node.name);
      if (value === undefined) throw new EquationError("unknown_variable", `Unknown variable “${node.name}”`);
      return value;
    }
    if (node.kind === "binary") {
      const a = run(node.left), b = run(node.right);
      switch (node.op) {
        case "+": return a + b; case "-": return a - b; case "*": return a * b;
        case "/": if (b === 0) throw new EquationError("division_by_zero", "Division by zero (use ZIDZ or XIDZ to define a value when the divisor is zero)"); return a / b;
        case "^": return a ** b; case "<": return +(a < b); case ">": return +(a > b);
        case "<=": return +(a <= b); case ">=": return +(a >= b); case "=": return +(a === b); case "<>": return +(a !== b);
      }
      throw new EquationError("syntax", "Unsupported operator");
    }
    // Only evaluate the selected branch: IF(x = 0, 0, 1/x) is safe at x = 0.
    if (node.name === "IF" || node.name === "IF_THEN_ELSE") return run(node.args[run(node.args[0]) !== 0 ? 1 : 2]);
    if (isStatefulFunction(node.name)) {
      if (!context.stateful) throw new EquationError("unsupported_function", `${node.name.replace("_", " ")} can only be used inside a simulation run`);
      return context.stateful({ name: node.name, site: node.site, argCount: node.args.length, arg: (index) => run(node.args[index]), argName: (index) => { const arg = node.args[index]; return arg?.kind === "name" ? arg.name : null; } });
    }
    if (node.name === "ZIDZ" || node.name === "XIDZ") {
      const divisor = run(node.args[1]);
      return Math.abs(divisor) < 1e-6 ? (node.name === "XIDZ" ? run(node.args[2]) : 0) : run(node.args[0]) / divisor;
    }
    const args = node.args.map(run), [a, b, c, d] = args;
    const time = values.get("time") ?? 0;
    const dt = values.get("time_step") ?? values.get("dt") ?? 0;
    const timePlus = time + dt / 2;
    switch (node.name) {
      case "MIN": return Math.min(...args); case "MAX": return Math.max(...args);
      case "ABS": return Math.abs(a); case "SQRT": return Math.sqrt(a); case "LN": return Math.log(a);
      case "LOG": return args.length === 2 ? Math.log(a) / Math.log(b) : Math.log(a);
      case "EXP": return Math.exp(a); case "SIN": return Math.sin(a); case "COS": return Math.cos(a); case "TAN": return Math.tan(a);
      case "POWER": return a ** b;
      case "STEP": return dt > 0 ? (timePlus > b ? a : 0) : (time >= b ? a : 0);
      case "PULSE": if (b < 0) throw new EquationError("invalid_argument", "PULSE duration cannot be negative"); return timePlus > a && timePlus < a + (b || dt) ? 1 : 0;
      case "PULSE_TRAIN": {
        // PULSE TRAIN(start, duration, repeat time, end): one pulse of `duration` every `repeat time` from start until end.
        if (b < 0) throw new EquationError("invalid_argument", "PULSE TRAIN duration cannot be negative");
        if (c <= 0) throw new EquationError("invalid_argument", "PULSE TRAIN repeat time must be positive");
        if (timePlus <= a) return 0;
        const pulseStart = a + Math.floor((timePlus - a) / c) * c;
        return pulseStart <= d && timePlus > pulseStart && timePlus < pulseStart + Math.max(b, dt) ? 1 : 0;
      }
      case "RAMP": return Math.max(0, (args.length === 3 && c > (b ?? 0) ? Math.min(time, c) : time) - (b ?? 0)) * a;
      case "LOOKUP": {
        const count = (args.length - 1) / 2, xs = args.slice(1, count + 1), ys = args.slice(count + 1);
        if (xs.some((x, i) => i > 0 && x <= xs[i - 1])) throw new EquationError("invalid_argument", "LOOKUP x values must strictly increase");
        if (a <= xs[0]) return ys[0];
        if (a >= xs[count - 1]) return ys[count - 1];
        const i = xs.findIndex((x) => x >= a);
        return ys[i - 1] + (a - xs[i - 1]) / (xs[i] - xs[i - 1]) * (ys[i] - ys[i - 1]);
      }
    }
    throw new EquationError("unsupported_function", "Unsupported function");
  };
  return requireFinite(run(tree));
}
