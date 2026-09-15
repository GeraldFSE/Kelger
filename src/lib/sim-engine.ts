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
/** DELAY FIXED: the inputs recorded at each step, starting at `startStep`. */
type PipelineState = { kind: "pipeline"; history: number[]; startStep: number; initial: number; pending: boolean };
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
  const totalSteps = Math.min(MAX_INTEGRATION_STEPS, Math.max(1, Math.round((settings.finalTime - settings.initialTime) / dt)));
  const saveEvery = Math.max(1, Math.round(settings.savePer / dt));
  const globalDelaySteps = Math.round(model.globalDelay / dt);

  const levels = new Map(stocks.map((stock) => [stock.id, stock.initialValue]));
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
    return { samples, issues: [issue], steps: samples.length };
  }

  function checkDelayTime(call: StatefulCall, delayTime: number) {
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
  function statefulOutput(equation: SimEquation, call: StatefulCall, step: number, initializing: boolean): number {
    const key = `${equation.id}:${call.site}`;
    const delayTime = call.arg(1);
    checkDelayTime(call, delayTime);
    const explicitInitial = call.argCount === 3 ? call.arg(2) : null;
    let state = functionStates.get(key);

    if (call.name === "DELAY_FIXED") {
      const shift = Math.max(0, Math.round(delayTime / dt));
      if (!state || (initializing && state.pending)) {
        const probe = probeInput(call);
        state = { kind: "pipeline", history: [], startStep: step, initial: explicitInitial ?? probe.value, pending: probe.pending };
        functionStates.set(key, state);
      }
      if (state.kind !== "pipeline") throw new EquationError("invalid_argument", "DELAY FIXED state is inconsistent");
      const input = probeInput(call);
      const index = step - state.startStep;
      if (index === state.history.length) state.history.push(input.value);
      else if (index === state.history.length - 1) state.history[index] = input.value;
      if (input.pending) state.pending = true; else if (!initializing) state.pending = false;
      // DELAY FIXED: the input `delay time` ago; the initial value until then. The delay is rounded to whole steps.
      const source = index - shift;
      return source >= 0 ? state.history[source] : state.initial;
    }

    const order = call.name === "DELAY3" || call.name === "DELAY3I" || call.name === "SMOOTH3" ? 3 : 1;
    const delay = call.name.startsWith("DELAY");
    if (!state || (initializing && state.pending)) {
      const probe = explicitInitial === null ? probeInput(call) : { value: explicitInitial, pending: false };
      // DELAYn levels hold input × stage time so the first output equals the input; SMOOTHn levels hold the input itself.
      const level = delay ? probe.value * (delayTime / order) : probe.value;
      state = { kind: "levels", delay, levels: Array.from({ length: order }, () => level), pending: probe.pending };
      functionStates.set(key, state);
    }
    if (state.kind !== "levels") throw new EquationError("invalid_argument", "Delay state is inconsistent");
    return levelOutput(state, delayTime);
  }

  /** Advances every level cascade one Euler step; visits every call site, including branches an IF did not take. */
  function advanceStates(values: Map<string, number>) {
    for (const equation of equations) {
      if (!hasStatefulCall(equation.tree)) continue;
      const read = { stateful: (call: StatefulCall) => {
        const state = functionStates.get(`${equation.id}:${call.site}`);
        if (!state) return 0;
        if (state.kind === "pipeline") {
          const index = state.history.length - 1 - Math.max(0, Math.round(call.arg(1) / dt));
          return index >= 0 ? state.history[index] : state.initial;
        }
        return levelOutput(state, call.arg(1));
      } };
      const visit = (tree: Expression) => {
        if (tree.kind === "binary") { visit(tree.left); visit(tree.right); return; }
        if (tree.kind !== "call") return;
        for (const arg of tree.args) visit(arg);
        if (!isStatefulFunction(tree.name)) return;
        const state = functionStates.get(`${equation.id}:${tree.site}`);
        if (!state || state.kind !== "levels") {
          if (state?.kind === "pipeline") {
            const shift = Math.max(0, Math.round(evaluateTree(tree.args[1], values, read) / dt));
            const excess = state.history.length - (shift + 1);
            if (excess > 0) { state.history.splice(0, excess); state.startStep += excess; }
          }
          return;
        }
        const input = evaluateTree(tree.args[0], values, read);
        const stageTime = evaluateTree(tree.args[1], values, read) / state.levels.length;
        let inflow = input;
        for (let stage = 0; stage < state.levels.length; stage += 1) {
          const level = state.levels[stage];
          if (state.delay) {
            // Each stage is a level drained at level / stage time; the drain feeds the next stage.
            const outflow = level / stageTime;
            state.levels[stage] = level + (inflow - outflow) * dt;
            inflow = outflow;
          } else {
            // Each stage exponentially tracks the previous stage's value.
            state.levels[stage] = level + (inflow - level) / stageTime * dt;
            inflow = level;
          }
        }
        state.pending = false;
      };
      visit(equation.tree);
    }
  }

  function evaluateAll(time: number, step: number, initializing: boolean, seed?: Map<string, number>) {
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
        value = override !== undefined ? override : evaluateTree(equation.tree, values, { stateful: (call) => statefulOutput(equation, call, step, initializing) });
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
      evaluated = evaluateAll(time, step, step === 0);
      // A second initial pass, seeded with the first, lets a level function whose input is computed later in the order start from the real input.
      if (step === 0 && [...functionStates.values()].some((state) => state.pending)) evaluated = evaluateAll(time, step, true, evaluated.values);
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
      const inflow = stock.inflowIds.reduce((sum, flowId) => sum + (applied[flowId] ?? 0), 0);
      const outflow = stock.outflowIds.reduce((sum, flowId) => sum + (applied[flowId] ?? 0), 0);
      const next = (levels.get(stock.id) ?? 0) + (inflow - outflow) * dt;
      if (!Number.isFinite(next)) return fail("nonfinite_result", `${stock.label} became non-finite`, time, { nodeIds: [stock.id] });
      levels.set(stock.id, settings.allowNegativeStocks ? next : Math.max(0, next));
    }
    try { advanceStates(evaluated.values); }
    catch (error) { return fail(codeFor(error), error instanceof Error ? error.message : "delay state could not be advanced", time); }
  }

  return { samples, issues: [], steps: totalSteps };
}

function hasStatefulCall(tree: Expression): boolean {
  if (tree.kind === "binary") return hasStatefulCall(tree.left) || hasStatefulCall(tree.right);
  if (tree.kind !== "call") return false;
  return isStatefulFunction(tree.name) || tree.args.some(hasStatefulCall);
}
