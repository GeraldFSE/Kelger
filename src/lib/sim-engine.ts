import { EquationError, evaluateTree, isStatefulFunction, type Expression, type StatefulCall } from "@/lib/equation";
import { MAX_INTEGRATION_STEPS, normalizeIdentifier, type SimEquation, type SimulationIssue, type SimulationIssueCode, type SimulationModel } from "@/lib/sim-model";

/**
 * Deterministic Euler engine over a compiled `SimulationModel`.
 *
 * Time semantics follow Vensim: the run visits every grid point from
 * INITIAL_TIME to FINAL_TIME in steps of TIME_STEP; equations are evaluated
 * at each point in dependency order using the current stock levels; stocks
 * are then advanced with `stock(t + dt) = stock(t) + net_rate(t) * dt`
 * (INTEG). Output is saved every SAVEPER. Level-based functions
 * (DELAY1, DELAY3, DELAY FIXED, SMOOTH, SMOOTH3) keep their own state per
 * call site and are advanced with the same Euler step as stocks.
 */

export type SimulationSample = {
  time: number;
  /** Stock and equation values keyed by normalized simulation name (id and label spellings). */
  values: Record<string, number>;
  /** Rate values that were applied to stocks at this time, keyed by flow equation ID. */
  flows: Record<string, number>;
};

export type EngineResult = {
  samples: SimulationSample[];
  issues: SimulationIssue[];
  /** Number of integration steps taken. */
  steps: number;
};

const HIDDEN_VALUES = new Set(["dt", "time_step", "initial_time", "final_time", "saveper"]);

function roundTime(value: number) {
  return Math.round(value * 1e9) / 1e9;
}

/** Cascade of first-order levels shared by DELAY1/DELAY3/SMOOTH/SMOOTH3. */
type LevelState = { kind: "levels"; delay: boolean; levels: number[]; pending: boolean };
/** DELAY FIXED: a bounded queue, with its delay captured at INITIAL TIME. */
type PipelineState = { kind: "pipeline"; history: number[]; cursor: number; pending: false };
type FunctionState = LevelState | PipelineState;

type EvaluationFailure = { equation: SimEquation; error: unknown };

function codeFor(error: unknown): SimulationIssueCode {
  if (!(error instanceof EquationError)) return "invalid_equation";
  switch (error.code) {
    case "division_by_zero": return "division_by_zero";
    case "nonfinite_result": return "nonfinite_result";
    case "unknown_variable": return "unknown_variable";
    case "invalid_argument": return "invalid_argument";
    case "unsupported_function": return "unsupported_function";
    default: return "invalid_equation";
  }
}

export function runSimulationModel(model: SimulationModel): EngineResult {
  const { settings, stocks, equations } = model;
  const dt = settings.timeStep;
  const totalSteps = Math.round((settings.finalTime - settings.initialTime) / dt);
  const saveEvery = Math.max(1, Math.round(settings.savePer / dt));
  const globalDelaySteps = Math.round(model.globalDelay / dt);

  const levels = new Map(stocks.map((stock) => [stock.id, stock.initialValue]));
  const aliases = new Map<string, string>();
  for (const equation of equations) { aliases.set(equation.name, equation.id); aliases.set(normalizeIdentifier(equation.label), equation.id); }
  const delayScales = new Map(equations.filter((equation) => equation.delayTimeScale).map((equation) => [equation.id, equation.delayTimeScale!]));
  const functionStates = new Map<string, FunctionState>();
  const flowHistory = new Map<string, number[]>();
  const samples: SimulationSample[] = [];

  function fail(code: SimulationIssueCode, message: string, time: number, target: { equation?: SimEquation; nodeIds?: string[] } = {}): EngineResult {
    const { equation } = target;
    const issue: SimulationIssue = {
      code,
      severity: "error",
      message: `${equation ? `${equation.label}: ` : ""}${message} at time ${time}.`,
      nodeIds: equation?.nodeIds ?? target.nodeIds ?? [],
      linkIds: equation?.linkIds ?? [],
      ...(equation ? { variableId: equation.id, equation: equation.expression } : {}),
      time,
    };
    return { samples, issues: [issue], steps: Math.round((time - settings.initialTime) / dt) };
  }

  function checkDelayTime(call: StatefulCall, delayTime: number) {
    if (!Number.isFinite(delayTime)) throw new EquationError("invalid_argument", "Delay time must be finite");
    if (call.name === "DELAY_FIXED") {
      if (!(delayTime >= 0)) throw new EquationError("invalid_argument", `DELAY FIXED needs a delay time of zero or more (got ${delayTime})`);
    } else if (!(delayTime > 0)) {
      throw new EquationError("invalid_argument", `${call.name.replace("_", " ")} needs a delay time greater than zero (got ${delayTime})`);
    }
  }

  /** Reads the input, falling back to the explicit initial (or 0) when the input is not computed yet in this pass. */
  function probeInput(call: StatefulCall) {
    try { return { value: call.arg(0), pending: false }; }
    catch (error) {
      if (error instanceof EquationError && error.code === "unknown_variable") return { value: call.argCount === 3 ? call.arg(2) : 0, pending: true };
      throw error;
    }
  }

  function levelOutput(state: LevelState, delayTime: number) {
    const last = state.levels[state.levels.length - 1];
    return state.delay ? last / (delayTime / state.levels.length) : last;
  }

  /**
   * Output of one level-based call site at the current time. At the initial
   * step the state is created from the input (or explicit initial argument);
   * afterwards it is only read here and advanced in `advanceStates`.
   */
  /** A delay time given as a bare constant declared in another time unit is scaled into the model's. */
  function delayScaleFor(name: string | null) {
    if (!name) return 1;
    const id = aliases.get(name);
    return (id && delayScales.get(id)) || 1;
  }

  function statefulOutput(equation: SimEquation, call: StatefulCall, initializing: boolean): number {
    const key = `${equation.id}:${call.site}`;
    let state = functionStates.get(key);
    if (state?.kind === "pipeline") return state.history[state.cursor];
    const delayTime = call.arg(1) * delayScaleFor(call.argName(1));
    checkDelayTime(call, delayTime);

    if (call.name === "DELAY_FIXED") {
      const shift = Math.max(1, Math.round(delayTime / dt));
      if (shift > MAX_INTEGRATION_STEPS) throw new EquationError("invalid_argument", `DELAY FIXED exceeds ${MAX_INTEGRATION_STEPS} stored steps`);
      const initial = call.arg(2);
      if (!Number.isFinite(initial)) throw new EquationError("nonfinite_result", "Delay initial value must be finite");
      state = { kind: "pipeline", history: Array.from({ length: shift }, () => initial), cursor: 0, pending: false };
      functionStates.set(key, state);
      return initial;
    }

    const order = call.name === "DELAY3" || call.name === "DELAY3I" || call.name === "SMOOTH3" ? 3 : 1;
    const delay = call.name.startsWith("DELAY");
    if (!state || (initializing && state.pending)) {
      const explicitInitial = call.argCount === 3 ? call.arg(2) : null;
      const probe = explicitInitial === null ? probeInput(call) : { value: explicitInitial, pending: false };
      // DELAYn levels hold input × stage time so the first output equals the input; SMOOTHn levels hold the input itself.
      const level = delay ? probe.value * (delayTime / order) : probe.value;
      if (!Number.isFinite(level)) throw new EquationError("nonfinite_result", "Delay initial state must be finite");
      state = { kind: "levels", delay, levels: Array.from({ length: order }, () => level), pending: probe.pending };
      functionStates.set(key, state);
    }
    if (state.kind !== "levels") throw new EquationError("invalid_argument", "Delay state is inconsistent");
    return levelOutput(state, delayTime);
  }

  /** Advances every level cascade one Euler step; visits every call site, including branches an IF did not take. */
  function advanceStates(values: Map<string, number>) {
    const nextStates = new Map<string, FunctionState>();
    const pipelineInputs: Array<{ state: PipelineState; input: number }> = [];
    for (const equation of equations) {
      if (!hasStatefulCall(equation.tree)) continue;
      if (model.overrides[equation.id] !== undefined) continue;
      try {
        const read = { stateful: (call: StatefulCall) => {
          const state = functionStates.get(`${equation.id}:${call.site}`);
          if (!state) throw new EquationError("invalid_argument", "Delay state was not initialized");
          if (state.kind === "pipeline") return state.history[state.cursor];
          const delayTime = call.arg(1) * delayScaleFor(call.argName(1));
          checkDelayTime(call, delayTime);
          return levelOutput(state, delayTime);
        } };
        const visit = (tree: Expression) => {
          if (tree.kind === "binary") { visit(tree.left); visit(tree.right); return; }
          if (tree.kind !== "call") return;
          for (const arg of tree.args) visit(arg);
          if (!isStatefulFunction(tree.name)) return;
          const key = `${equation.id}:${tree.site}`;
          const state = functionStates.get(key);
          if (!state) throw new EquationError("invalid_argument", "Delay state was not initialized");
          const input = evaluateTree(tree.args[0], values, read);
          if (state.kind === "pipeline") {
            pipelineInputs.push({ state, input });
            return;
          }
          const stageTime = evaluateTree(tree.args[1], values, read) * delayScaleFor(tree.args[1].kind === "name" ? tree.args[1].name : null) / state.levels.length;
          if (!(stageTime > 0) || !Number.isFinite(stageTime)) throw new EquationError("invalid_argument", "Delay stage time must be finite and positive");
          const nextLevels = [...state.levels];
          let inflow = input;
          for (let stage = 0; stage < state.levels.length; stage += 1) {
            const level = state.levels[stage];
            if (state.delay) {
              // Each stage is a level drained at level / stage time; the drain feeds the next stage.
              const outflow = level / stageTime;
              nextLevels[stage] = level + (inflow - outflow) * dt;
              inflow = outflow;
            } else {
              // Each stage exponentially tracks the previous stage's value.
              nextLevels[stage] = level + (inflow - level) / stageTime * dt;
              inflow = level;
            }
          }
          if (nextLevels.some((level) => !Number.isFinite(level))) throw new EquationError("nonfinite_result", "Delay state became non-finite");
          nextStates.set(key, { ...state, levels: nextLevels, pending: false });
        };
        visit(equation.tree);
      } catch (error) { throw { equation, error } satisfies EvaluationFailure; }
    }
    // Commit after every input has been evaluated; fixed-delay queues advance in O(1).
    for (const { state, input } of pipelineInputs) {
      state.history[state.cursor] = input;
      state.cursor = (state.cursor + 1) % state.history.length;
    }
    for (const [key, state] of nextStates) functionStates.set(key, state);
  }

  function evaluateAll(time: number, initializing: boolean, seed?: Map<string, number>) {
    const values = new Map<string, number>(seed);
    values.set("time", time);
    values.set("dt", dt);
    values.set("time_step", dt);
    values.set("initial_time", settings.initialTime);
    values.set("final_time", settings.finalTime);
    values.set("saveper", settings.savePer);
    for (const stock of stocks) {
      const level = levels.get(stock.id) ?? 0;
      values.set(stock.name, level);
      values.set(normalizeIdentifier(stock.label), level);
    }
    const flows: Record<string, number> = {};
    for (const equation of equations) {
      let value: number;
      const override = model.overrides[equation.id];
      try {
        const context = { stateful: (call: StatefulCall) => statefulOutput(equation, call, initializing) };
        // Initialize all call sites at t0, including nested calls and inactive IF branches.
        const initialize = (tree: Expression) => {
          if (tree.kind === "binary") { initialize(tree.left); initialize(tree.right); }
          if (tree.kind !== "call") return;
          tree.args.forEach(initialize);
          if (isStatefulFunction(tree.name)) evaluateTree(tree, values, context);
        };
        if (initializing && override === undefined) initialize(equation.tree);
        value = override !== undefined ? override : evaluateTree(equation.tree, values, context);
      } catch (error) {
        throw { equation, error } satisfies EvaluationFailure;
      }
      values.set(equation.name, value);
      values.set(normalizeIdentifier(equation.label), value);
      if (equation.role === "flow") flows[equation.id] = value;
    }
    return { values, flows };
  }

  for (let step = 0; step <= totalSteps; step += 1) {
    const time = roundTime(settings.initialTime + step * dt);
    let evaluated: ReturnType<typeof evaluateAll>;
    try {
      evaluated = evaluateAll(time, step === 0);
      // A second initial pass, seeded with the first, lets a level function whose input is computed later in the order start from the real input.
      if (step === 0 && [...functionStates.values()].some((state) => state.pending)) evaluated = evaluateAll(time, true, evaluated.values);
    } catch (thrown) {
      const { equation, error } = thrown as EvaluationFailure;
      return fail(codeFor(error), error instanceof Error ? error.message : "equation could not be evaluated", time, { equation });
    }

    // Legacy global delay: each rate reaches its stocks `globalDelay` later (zero before then).
    const applied: Record<string, number> = {};
    for (const [flowId, value] of Object.entries(evaluated.flows)) {
      const history = flowHistory.get(flowId) ?? [];
      history.push(value);
      if (history.length > globalDelaySteps + 1) history.shift();
      flowHistory.set(flowId, history);
      applied[flowId] = globalDelaySteps > 0 && step < globalDelaySteps ? 0 : history[0];
    }

    if (step % saveEvery === 0 || step === totalSteps) {
      samples.push({ time, values: Object.fromEntries([...evaluated.values.entries()].filter(([key]) => !HIDDEN_VALUES.has(key))), flows: applied });
    }
    if (step === totalSteps) break;

    for (const stock of stocks) {
      let netRate: number;
      if (stock.netEquation) {
        // INTEG(net rate, initial): the stock's own equation defines its derivative.
        try { netRate = evaluateTree(stock.netEquation.tree, evaluated.values); }
        catch (error) { return fail(codeFor(error), `${error instanceof Error ? error.message : "INTEG equation could not be evaluated"} in its INTEG equation`, time, { nodeIds: [stock.id] }); }
      } else {
        const inflow = stock.inflows.reduce((sum, flow) => sum + (applied[flow.id] ?? 0) * flow.scale, 0);
        const outflow = stock.outflows.reduce((sum, flow) => sum + (applied[flow.id] ?? 0) * flow.scale, 0);
        netRate = inflow - outflow;
      }
      const next = (levels.get(stock.id) ?? 0) + netRate * dt;
      if (!Number.isFinite(next)) return fail("nonfinite_result", `${stock.label} became non-finite`, time, { nodeIds: [stock.id] });
      if (settings.allowNegativeStocks === false && next < 0) return fail("negative_stock", `${stock.label} would become negative; constrain its outflow equation or use a smaller TIME STEP`, time, { nodeIds: [stock.id] });
      levels.set(stock.id, next);
    }
    try { advanceStates(evaluated.values); }
    catch (thrown) {
      const { equation, error } = thrown as EvaluationFailure;
      return fail(codeFor(error), error instanceof Error ? error.message : "delay state could not be advanced", time, { equation });
    }
  }

  return { samples, issues: [], steps: totalSteps };
}

function hasStatefulCall(tree: Expression): boolean {
  if (tree.kind === "binary") return hasStatefulCall(tree.left) || hasStatefulCall(tree.right);
  if (tree.kind !== "call") return false;
  return isStatefulFunction(tree.name) || tree.args.some(hasStatefulCall);
}
