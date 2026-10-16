/** Bounded, derivative-free Powell direction-set minimisation. Coordinates are scaled to [0, 1]. */
export type ParameterBound = { id: string; start: number; min: number; max: number };
export type PowellOptions = { maxEvaluations?: number; parameterTolerance?: number; errorTolerance?: number };
export type PowellResult = { values: number[]; error: number; evaluations: number; status: "converged" | "limit" | "insensitive" | "failed" };

export function minimizePowell(objective: (values: number[]) => number, bounds: ParameterBound[], options: PowellOptions = {}, progress?: (result: PowellResult) => void): PowellResult {
  if (!bounds.length || bounds.length > 30 || new Set(bounds.map(b => b.id)).size !== bounds.length || bounds.some(b => ![b.start, b.min, b.max].every(Number.isFinite) || !Number.isFinite(b.max - b.min) || b.min >= b.max || b.start < b.min || b.start > b.max)) throw new Error("Choose unique parameters with finite bounds containing their starting values (at most 30).");
  const maxEvaluations = options.maxEvaluations ?? 1500, xtol = options.parameterTolerance ?? 1e-6, ftol = options.errorTolerance ?? 1e-8;
  if (!Number.isInteger(maxEvaluations) || maxEvaluations < 10 || maxEvaluations > 100_000 || !Number.isFinite(xtol) || xtol <= 0 || xtol >= 1 || !Number.isFinite(ftol) || ftol <= 0 || ftol >= 1) throw new Error("Check the evaluation limit and positive tolerances below 1.");
  const n = bounds.length;
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  const decode = (x: number[]) => x.map((value, i) => {
    const v = clamp(value), { min, max } = bounds[i], width = max - min;
    // Decode from the nearer endpoint, preserving exact bounds despite width rounding.
    return Math.max(min, Math.min(max, v <= 0.5 ? min + v * width : max - (1 - v) * width));
  });
  const initial = bounds.map(b => b.start - b.min <= b.max - b.start ? (b.start - b.min) / (b.max - b.min) : 1 - (b.max - b.start) / (b.max - b.min));
  let bestValues = bounds.map(b => b.start), bestError = Infinity, evaluations = 0, finiteEvaluations = 0, lowError = Infinity, highError = -Infinity;
  const result = (status: PowellResult["status"]): PowellResult => ({ values: [...bestValues], error: bestError, evaluations, status: bestError === Infinity ? "failed" : status });
  const evaluate = (x: number[], values = decode(x)) => {
    if (evaluations >= maxEvaluations) return Infinity;
    const raw = objective([...values]); evaluations++;
    const error = Number.isFinite(raw) ? raw : Infinity;
    if (error < bestError) { bestError = error; bestValues = [...values]; }
    if (Number.isFinite(error)) { finiteEvaluations++; lowError = Math.min(lowError, error); highError = Math.max(highError, error); }
    if (evaluations === 1 || evaluations % 10 === 0) progress?.(result("limit"));
    return error;
  };
  let x = initial, fx = evaluate(x, bestValues);
  const directions = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => Number(i === j)));
  const search = (origin: number[], direction: number[], initialError: number) => {
    const size = Math.max(...direction.map(Math.abs));
    if (!size) return { x: origin, error: initialError };
    const unit = direction.map(value => value / size);
    let left = -Infinity, right = Infinity;
    unit.forEach((d, i) => { if (d !== 0) { const a = -origin[i] / d, b = (1 - origin[i]) / d; left = Math.max(left, Math.min(a, b)); right = Math.min(right, Math.max(a, b)); } });
    if (!Number.isFinite(left) || !Number.isFinite(right) || right <= left) return { x: origin, error: initialError };
    let alpha = 0, error = initialError;
    const point = (a: number) => origin.map((v, i) => clamp(v + a * unit[i]));
    const samples = new Map<number, number>([[0, initialError]]);
    const probe = (a: number) => {
      let f = samples.get(a);
      if (f === undefined) { f = evaluate(point(a)); samples.set(a, f); }
      if (f < error) { error = f; alpha = a; }
      return f;
    };
    probe(left); probe(right);
    // Safeguarded Brent search seeded by the known finite point. Unlike an unseeded
    // golden search, invalid probes cannot discard the interval around a valid start.
    const golden = (3 - Math.sqrt(5)) / 2;
    let current = alpha, previous = alpha, older = alpha, fc = error, fp = error, fo = error, step = 0, priorStep = 0;
    while (evaluations < maxEvaluations) {
      const midpoint = (left + right) / 2, tolerance = Math.max(xtol / 3, Number.EPSILON * Math.max(1, Math.abs(current)));
      if (Math.abs(current - midpoint) <= 2 * tolerance - (right - left) / 2) break;
      let parabolic = false;
      if (Math.abs(priorStep) > tolerance && [fc, fp, fo].every(Number.isFinite)) {
        const scale = Math.max(Math.abs(fc), Math.abs(fp), Math.abs(fo)) || 1;
        const r = (current - previous) * (fc / scale - fo / scale), q = (current - older) * (fc / scale - fp / scale);
        let numerator = (current - older) * q - (current - previous) * r, denominator = 2 * (q - r);
        if (denominator > 0) numerator = -numerator; else denominator = -denominator;
        const oldStep = priorStep; priorStep = step;
        if (denominator > 0 && Math.abs(numerator) < Math.abs(0.5 * denominator * oldStep) && numerator > denominator * (left - current) && numerator < denominator * (right - current)) {
          step = numerator / denominator; parabolic = true;
          if (current + step - left < 2 * tolerance || right - current - step < 2 * tolerance) step = midpoint >= current ? tolerance : -tolerance;
        }
      }
      if (!parabolic) { priorStep = (current < midpoint ? right : left) - current; step = golden * priorStep; }
      const next = Math.max(left, Math.min(right, current + (Math.abs(step) >= tolerance ? step : step >= 0 ? tolerance : -tolerance)));
      if (next === current) break; // No representable progress remains.
      const fn = probe(next);
      if (fn <= fc) {
        if (next < current) right = current; else left = current;
        older = previous; fo = fp; previous = current; fp = fc; current = next; fc = fn;
      } else {
        if (next < current) left = next; else right = next;
        if (fn <= fp || previous === current) { older = previous; fo = fp; previous = next; fp = fn; }
        else if (fn <= fo || older === current || older === previous) { older = next; fo = fn; }
      }
    }
    return { x: point(alpha), error };
  };
  while (evaluations < maxEvaluations) {
    const start = [...x], startError = fx;
    let largest = 0, index = 0, largestBefore = fx, largestAfter = fx;
    for (let i = 0; i < n && evaluations < maxEvaluations; i++) {
      const before = fx, next = search(x, directions[i], fx); x = next.x; fx = next.error;
      if (before - fx > largest) { largest = before - fx; largestBefore = before; largestAfter = fx; index = i; }
    }
    if (evaluations >= maxEvaluations) break;
    const delta = x.map((v, i) => v - start[i]);
    const movement = Math.max(...delta.map(Math.abs));
    const errorScale = Math.max(Math.abs(startError), Math.abs(fx));
    const settledError = Number.isFinite(startError) && (errorScale === 0 || 2 * Math.abs(startError / errorScale - fx / errorScale) <= ftol * (Math.abs(startError / errorScale) + Math.abs(fx / errorScale)));
    if (Number.isFinite(fx) && movement <= xtol && settledError) {
      const scale = Math.max(Math.abs(highError), Math.abs(lowError));
      const flat = finiteEvaluations === evaluations && (scale === 0 || highError / scale - lowError / scale <= 8 * Number.EPSILON);
      return result(flat ? "insensitive" : "converged");
    }
    if (!Number.isFinite(fx) && movement === 0) return result("failed");
    // Powell's extrapolation test replaces the direction with the greatest decrease.
    let distance = 1;
    delta.forEach((d, i) => { if (d > 0) distance = Math.min(distance, (1 - x[i]) / d); else if (d < 0) distance = Math.min(distance, -x[i] / d); });
    const extrapolated = x.map((v, i) => clamp(v + distance * delta[i]));
    if (movement > 0 && distance > 0) {
      const extraError = evaluate(extrapolated);
      // This test is homogeneous in objective values. Scale first to avoid cubing
      // extremely small/large errors into zero or Infinity.
      const scale = Math.max(Math.abs(startError), Math.abs(fx), Math.abs(extraError), Math.abs(largestBefore), Math.abs(largestAfter)) || 1;
      const a = startError / scale, b = fx / scale, c = extraError / scale, decrease = largestBefore / scale - largestAfter / scale;
      const t = 2 * (a - 2 * b + c) * (a - b - decrease) ** 2 - decrease * (a - c) ** 2;
      if (extraError < startError && t < 0) { const next = search(x, delta, fx); x = next.x; fx = next.error; directions[index] = directions[n - 1]; directions[n - 1] = delta.map(v => v / movement); }
    }
  }
  return result("limit");
}
