/** Bounded, derivative-free Powell direction-set minimisation. Coordinates are scaled to [0, 1]. */
export type ParameterBound = { id: string; start: number; min: number; max: number };
export type PowellOptions = { maxEvaluations?: number; parameterTolerance?: number; errorTolerance?: number };
export type PowellResult = { values: number[]; error: number; evaluations: number; status: "converged" | "limit" | "insensitive" | "failed" };

export function minimizePowell(objective: (values: number[]) => number, bounds: ParameterBound[], options: PowellOptions = {}, progress?: (result: PowellResult) => void): PowellResult {
  if (!bounds.length || bounds.length > 30 || new Set(bounds.map(b => b.id)).size !== bounds.length || bounds.some(b => ![b.start, b.min, b.max].every(Number.isFinite) || !Number.isFinite(b.max - b.min) || b.min >= b.max || b.start < b.min || b.start > b.max)) throw new Error("Choose unique parameters with finite bounds containing their starting values (at most 30).");
  const maxEvaluations = options.maxEvaluations ?? 1500, xtol = options.parameterTolerance ?? 1e-6, ftol = options.errorTolerance ?? 1e-8;
  if (!Number.isInteger(maxEvaluations) || maxEvaluations < 10 || maxEvaluations > 100_000 || !Number.isFinite(xtol) || xtol <= 0 || xtol >= 1 || !Number.isFinite(ftol) || ftol <= 0 || ftol >= 1) throw new Error("Check the evaluation limit and positive tolerances below 1.");
  const n = bounds.length;
  const decode = (x: number[]) => x.map((v, i) => bounds[i].min + Math.max(0, Math.min(1, v)) * (bounds[i].max - bounds[i].min));
  let best = bounds.map(b => (b.start - b.min) / (b.max - b.min)), bestError = Infinity, evaluations = 0, lowError = Infinity, highError = -Infinity;
  const result = (status: PowellResult["status"]): PowellResult => ({ values: decode(best), error: bestError, evaluations, status: bestError === Infinity ? "failed" : status });
  const evaluate = (x: number[]) => {
    if (evaluations >= maxEvaluations) return Infinity;
    const raw = objective(decode(x)); evaluations++;
    const error = Number.isFinite(raw) ? raw : Infinity;
    if (error < bestError) { bestError = error; best = [...x]; }
    if (Number.isFinite(error)) { lowError = Math.min(lowError, error); highError = Math.max(highError, error); }
    if (evaluations === 1 || evaluations % 10 === 0) progress?.(result("limit"));
    return error;
  };
  let x = [...best], fx = evaluate(x);
  const directions = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => Number(i === j)));
  const search = (origin: number[], direction: number[], initialError: number) => {
    let left = -Infinity, right = Infinity;
    direction.forEach((d, i) => { if (Math.abs(d) > 1e-14) { const a = -origin[i] / d, b = (1 - origin[i]) / d; left = Math.max(left, Math.min(a, b)); right = Math.min(right, Math.max(a, b)); } });
    if (!Number.isFinite(left) || !Number.isFinite(right) || right - left < xtol) return { x: origin, error: initialError };
    let alpha = 0, error = initialError;
    const point = (a: number) => origin.map((v, i) => Math.max(0, Math.min(1, v + a * direction[i])));
    const probe = (a: number) => { const f = evaluate(point(a)); if (f < error) { error = f; alpha = a; } return f; };
    probe(left); probe(right);
    const ratio = (Math.sqrt(5) - 1) / 2;
    let a = right - ratio * (right - left), b = left + ratio * (right - left), fa = probe(a), fb = probe(b);
    for (let step = 0; step < 80 && evaluations < maxEvaluations && right - left > xtol; step++) {
      if (fa < fb) { right = b; b = a; fb = fa; a = right - ratio * (right - left); fa = probe(a); }
      else { left = a; a = b; fa = fb; b = left + ratio * (right - left); fb = probe(b); }
    }
    return { x: point(alpha), error };
  };
  while (evaluations < maxEvaluations) {
    const start = [...x], startError = fx;
    let largest = 0, index = 0;
    for (let i = 0; i < n && evaluations < maxEvaluations; i++) {
      const before = fx, next = search(x, directions[i], fx); x = next.x; fx = next.error;
      if (before - fx > largest) { largest = before - fx; index = i; }
    }
    if (evaluations >= maxEvaluations) break;
    const delta = x.map((v, i) => v - start[i]);
    const movement = Math.max(...delta.map(Math.abs));
    if (Number.isFinite(fx) && (movement <= xtol || (Number.isFinite(startError) && 2 * Math.abs(startError - fx) <= ftol * (Math.abs(startError) + Math.abs(fx) + 1e-20)))) {
      return result(highError - lowError <= 1e-14 * Math.max(1, Math.abs(highError)) ? "insensitive" : "converged");
    }
    if (!Number.isFinite(fx) && movement === 0) return result("failed");
    // Powell's extrapolation test replaces the direction with the greatest decrease.
    const extrapolated = x.map((v, i) => v + delta[i]);
    if (movement > xtol && extrapolated.every(v => v >= 0 && v <= 1)) {
      const extraError = evaluate(extrapolated);
      const t = 2 * (startError - 2 * fx + extraError) * (startError - fx - largest) ** 2 - largest * (startError - extraError) ** 2;
      if (extraError < startError && t < 0) { const next = search(x, delta, fx); x = next.x; fx = next.error; directions[index] = directions[n - 1]; directions[n - 1] = delta.map(v => v / movement); }
    }
  }
  return result("limit");
}
