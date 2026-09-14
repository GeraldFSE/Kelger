/** Safe expression tree shared by evaluation and dimensional analysis; no eval. */
export type Expression = { kind: "number"; value: number } | { kind: "name"; name: string }
  | { kind: "binary"; op: string; left: Expression; right: Expression }
  | { kind: "call"; name: string; args: Expression[] };

export const FUNCTIONS = ["MIN", "MAX", "ABS", "SQRT", "LN", "LOG", "EXP", "SIN", "COS", "TAN", "IF", "IF_THEN_ELSE", "STEP", "PULSE", "RAMP", "LOOKUP"];
const precedence: Record<string, number> = { "<": 1, ">": 1, "<=": 1, ">=": 1, "=": 1, "<>": 1, "+": 2, "-": 2, "*": 3, "/": 3, "^": 4 };

function normalizeSyntax(input: string) {
  let text = input.replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/[−–—]/g, "-").replace(/\bIF\s+THEN\s+ELSE\b/gi, "IF_THEN_ELSE").replace(/\bTIME\s+STEP\b/gi, "TIME_STEP");
  // Vensim-style literal coordinate tables, without optional chart-axis metadata.
  text = text.replace(/WITH\s+LOOKUP\s*\(([^,]+),\s*\(\s*((?:\([^()]+\)\s*,?\s*)+)\)\s*\)/gi, (_, inputExpression: string, table: string) => {
    const pairs = [...table.matchAll(/\(\s*([^,()]+)\s*,\s*([^,()]+)\s*\)/g)];
    if (pairs.length < 2) throw new Error("WITH LOOKUP needs at least two coordinate pairs");
    for (const pair of pairs) if (!Number.isFinite(Number(pair[1])) || !Number.isFinite(Number(pair[2]))) throw new Error("WITH LOOKUP coordinates must be numbers");
    return `LOOKUP(${inputExpression},${pairs.map((p) => p[1]).join(",")},${pairs.map((p) => p[2]).join(",")})`;
  });
  return text;
}

export function parseExpression(input: string): Expression {
  if (!input.trim()) throw new Error("Expression is empty");
  const text = normalizeSyntax(input);
  const tokens: string[] = [];
  const pattern = /\s*(\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|[a-z_][a-z_0-9]*|<=|>=|<>|!=|==|[+\-*/^<>=(),])/iy;
  let position = 0;
  while (position < text.trimEnd().length) {
    pattern.lastIndex = position;
    const match = pattern.exec(text);
    if (!match) throw new Error(`Unsupported expression near “${text.slice(position, position + 15)}”`);
    tokens.push(match[1] === "==" ? "=" : match[1] === "!=" ? "<>" : match[1]);
    position = pattern.lastIndex;
  }
  let cursor = 0;
  function expect(value: string) { if (tokens[cursor++] !== value) throw new Error(`Expected “${value}”`); }
  function primary(): Expression {
    const token = tokens[cursor++];
    if (!token) throw new Error("Expected a value");
    if (token === "-" || token === "+") return { kind: "binary", op: token, left: { kind: "number", value: 0 }, right: binary(4) };
    if (token === "(") { const value = binary(0); expect(")"); return value; }
    if (/^[\d.]/.test(token)) {
      const value = Number(token);
      if (!Number.isFinite(value)) throw new Error("Number is outside the supported range");
      return { kind: "number", value };
    }
    if (!/^[a-z_]/i.test(token)) throw new Error("Expected a number or variable");
    if (tokens[cursor] !== "(") return { kind: "name", name: token.toLowerCase() };
    cursor++;
    const args: Expression[] = [];
    if (tokens[cursor] !== ")") {
      do { args.push(binary(0)); if (tokens[cursor] !== ",") break; cursor++; } while (true);
    }
    expect(")");
    const name = token.toUpperCase();
    const arity = name === "MIN" || name === "MAX" ? args.length >= 1
      : name === "LOOKUP" ? args.length >= 5 && args.length % 2 === 1
      : ["IF", "IF_THEN_ELSE"].includes(name) ? args.length === 3
      : name === "RAMP" ? args.length >= 1 && args.length <= 3
      : ["STEP", "PULSE"].includes(name) ? args.length === 2 : args.length === 1;
    if (!FUNCTIONS.includes(name) || !arity) throw new Error(`Unsupported function or argument count: ${name}`);
    return { kind: "call", name, args };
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
  if (cursor !== tokens.length) throw new Error("Expression has an unexpected token");
  return result;
}

export function expressionReferences(tree: Expression): string[] {
  if (tree.kind === "number") return [];
  if (tree.kind === "name") return [tree.name];
  return [...new Set((tree.kind === "binary" ? [tree.left, tree.right] : tree.args).flatMap(expressionReferences))];
}

export function evaluateTree(tree: Expression, values: Map<string, number>): number {
  const run = (node: Expression): number => {
    if (node.kind === "number") return node.value;
    if (node.kind === "name") {
      const value = values.get(node.name);
      if (value === undefined) throw new Error(`Unknown variable “${node.name}”`);
      return value;
    }
    if (node.kind === "binary") {
      const a = run(node.left), b = run(node.right);
      switch (node.op) {
        case "+": return a + b; case "-": return a - b; case "*": return a * b;
        case "/": if (b === 0) throw new Error("Division by zero"); return a / b;
        case "^": return a ** b; case "<": return +(a < b); case ">": return +(a > b);
        case "<=": return +(a <= b); case ">=": return +(a >= b); case "=": return +(a === b); case "<>": return +(a !== b);
      }
      throw new Error("Unsupported operator");
    }
    // Only evaluate the selected branch: IF(x = 0, 0, 1/x) is safe at x = 0.
    if (node.name === "IF" || node.name === "IF_THEN_ELSE") return run(node.args[run(node.args[0]) !== 0 ? 1 : 2]);
    const args = node.args.map(run), [a, b, c] = args;
    const time = values.get("time") ?? 0;
    switch (node.name) {
      case "MIN": return Math.min(...args); case "MAX": return Math.max(...args);
      case "ABS": return Math.abs(a); case "SQRT": return Math.sqrt(a); case "LN": case "LOG": return Math.log(a);
      case "EXP": return Math.exp(a); case "SIN": return Math.sin(a); case "COS": return Math.cos(a); case "TAN": return Math.tan(a);
      case "STEP": return time >= b ? a : 0;
      case "PULSE": if (b < 0) throw new Error("PULSE duration cannot be negative"); return time >= a && time < a + b ? 1 : 0;
      case "RAMP": return Math.max(0, (args.length === 3 && c > (b ?? 0) ? Math.min(time, c) : time) - (b ?? 0)) * a;
      case "LOOKUP": {
        const count = (args.length - 1) / 2, xs = args.slice(1, count + 1), ys = args.slice(count + 1);
        if (xs.some((x, i) => i > 0 && x <= xs[i - 1])) throw new Error("LOOKUP x values must strictly increase");
        if (a <= xs[0]) return ys[0];
        if (a >= xs[count - 1]) return ys[count - 1];
        const i = xs.findIndex((x) => x >= a);
        return ys[i - 1] + (a - xs[i - 1]) / (xs[i] - xs[i - 1]) * (ys[i] - ys[i - 1]);
      }
    }
    throw new Error("Unsupported function");
  };
  const result = run(tree);
  if (!Number.isFinite(result)) throw new Error("Expression returned a non-finite value");
  return result;
}
