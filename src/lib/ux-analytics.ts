/** Pool only additive activity counts from the legacy aggregate endpoint.
 * Never sum group-level distinct-owner counts or relabel learning scores as UX.
 */
export const UX_ACTIVITY_FIELDS = ["projects", "consented", "simulation_runs", "failed_runs", "guide_requests", "model_changes"] as const;
export type LegacyActivity = Record<string, number | string | null>;
export function summarizeUxActivity(rows: LegacyActivity[]) {
  return Object.fromEntries(UX_ACTIVITY_FIELDS.map(key => [key, rows.reduce((total, row) => {
    const value = Number(row[key]);
    return total + (Number.isFinite(value) && value >= 0 ? value : 0);
  }, 0)])) as Record<typeof UX_ACTIVITY_FIELDS[number], number>;
}
