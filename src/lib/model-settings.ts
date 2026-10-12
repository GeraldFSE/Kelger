import { MAX_SAVED_POINTS, type SimulationSettings } from "@/lib/sim-model";

/**
 * Vensim-style "Model settings → Time bounds" chosen when a project is
 * created: units for time, INITIAL TIME, FINAL TIME and TIME STEP. Results
 * are always saved every TIME STEP (SAVEPER = TIME STEP), so there is no
 * separate save interval. Pure module: parsing, validation and conversion
 * only; storage lives in `session-registry.ts` and the cloud RPCs.
 */

export const TIME_UNITS = ["second", "minute", "hour", "day", "week", "month", "year"] as const;
export type TimeUnit = (typeof TIME_UNITS)[number];

/** Suggested TIME STEP values: Vensim's powers of two land on the time grid exactly. Any positive step is accepted. */
export const TIME_STEP_OPTIONS = [1, 0.5, 0.25, 0.125, 0.0625, 0.03125] as const;

export type ModelSettings = {
  timeUnit: TimeUnit;
  initialTime: number;
  finalTime: number;
  timeStep: number;
};

export const DEFAULT_MODEL_SETTINGS: ModelSettings = { timeUnit: "month", initialTime: 0, finalTime: 100, timeStep: 1 };

export type ModelSettingsDraft = { timeUnit: string; initialTime: string; finalTime: string; timeStep: string };
export type ModelSettingsField = keyof ModelSettingsDraft;

export function toModelSettingsDraft(settings: ModelSettings): ModelSettingsDraft {
  return { timeUnit: settings.timeUnit, initialTime: String(settings.initialTime), finalTime: String(settings.finalTime), timeStep: String(settings.timeStep) };
}

export function isTimeUnit(value: unknown): value is TimeUnit {
  return typeof value === "string" && (TIME_UNITS as readonly string[]).includes(value);
}

export type ModelSettingsValidation =
  | { ok: true; settings: ModelSettings }
  | { ok: false; errors: Partial<Record<ModelSettingsField, string>> };

/** Validates a form draft; every message is written for the learner. */
export function validateModelSettings(draft: ModelSettingsDraft): ModelSettingsValidation {
  const errors: Partial<Record<ModelSettingsField, string>> = {};
  const initialTime = Number(draft.initialTime.trim());
  const finalTime = Number(draft.finalTime.trim());
  const timeStep = Number(draft.timeStep.trim());
  if (!isTimeUnit(draft.timeUnit)) errors.timeUnit = "Choose the unit of time the model runs in.";
  if (!draft.initialTime.trim() || !Number.isFinite(initialTime)) errors.initialTime = "INITIAL TIME must be a number.";
  if (!draft.finalTime.trim() || !Number.isFinite(finalTime)) errors.finalTime = "FINAL TIME must be a number.";
  if (!draft.timeStep.trim() || !Number.isFinite(timeStep) || timeStep <= 0) errors.timeStep = "TIME STEP must be greater than zero.";
  if (Object.keys(errors).length) return { ok: false, errors };
  if (finalTime <= initialTime) errors.finalTime = "FINAL TIME must be later than INITIAL TIME.";
  const steps = (finalTime - initialTime) / timeStep;
  if (!errors.finalTime && Math.abs(Math.round(steps) - steps) > 1e-9) errors.finalTime = `FINAL TIME − INITIAL TIME must be a whole multiple of TIME STEP (${timeStep}).`;
  // Every step is saved, so the saved-point limit is the binding one.
  if (!errors.finalTime && Math.round(steps) + 1 > MAX_SAVED_POINTS) errors.timeStep = `This window needs ${Math.round(steps).toLocaleString("en-US")} steps; the limit is ${(MAX_SAVED_POINTS - 1).toLocaleString("en-US")}. Use a larger TIME STEP or a shorter window.`;
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, settings: { timeUnit: draft.timeUnit as TimeUnit, initialTime, finalTime, timeStep } };
}

/** Results are saved every TIME STEP by design. */
export function toSimulationSettings(settings: ModelSettings): SimulationSettings {
  return { initialTime: settings.initialTime, finalTime: settings.finalTime, timeStep: settings.timeStep, savePer: settings.timeStep, timeUnit: settings.timeUnit };
}

export function fromSimulationSettings(settings: SimulationSettings, fallbackUnit: TimeUnit = DEFAULT_MODEL_SETTINGS.timeUnit): ModelSettings {
  return { timeUnit: isTimeUnit(settings.timeUnit) ? settings.timeUnit : fallbackUnit, initialTime: settings.initialTime, finalTime: settings.finalTime, timeStep: settings.timeStep };
}

/** Accepts untrusted stored JSON (localStorage or a cloud column); returns null unless every field is valid. */
export function parseModelSettings(value: unknown): ModelSettings | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const draft: ModelSettingsDraft = {
    timeUnit: typeof record.timeUnit === "string" ? record.timeUnit : "",
    initialTime: typeof record.initialTime === "number" ? String(record.initialTime) : "",
    finalTime: typeof record.finalTime === "number" ? String(record.finalTime) : "",
    timeStep: typeof record.timeStep === "number" ? String(record.timeStep) : "",
  };
  const result = validateModelSettings(draft);
  return result.ok ? result.settings : null;
}
