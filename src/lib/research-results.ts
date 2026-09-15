export const SCORE_FIELDS = ["pre_score", "post_score", "model_score", "sensitivity_score", "delay_score", "duration_minutes"] as const;
export type ScoreField = typeof SCORE_FIELDS[number];
export function parseScores(values: Record<ScoreField, string>, completed: boolean) {
  const scores: Record<string, number | boolean | null> = { completed };
  for (const field of SCORE_FIELDS) {
    const raw = values[field].trim();
    const number = raw ? Number(raw) : null;
    if (number !== null && (!Number.isFinite(number) || number < 0 || number > (field === "duration_minutes" ? 10000 : 100))) throw new Error(`Invalid ${field.replaceAll("_", " ")}.`);
    scores[field] = number;
  }
  return scores;
}
export function displayMean(mean: unknown, n: unknown) {
  return mean === null || mean === undefined || !Number(n) ? "Not collected" : `${Number(mean).toFixed(1)} (n=${Number(n)})`;
}
