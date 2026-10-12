"use client";

import { Input } from "@/components/ui/input";
import { TIME_STEP_OPTIONS, TIME_UNITS, type ModelSettingsDraft, type ModelSettingsField } from "@/lib/model-settings";

/**
 * Vensim-style "Time bounds": Units for Time, INITIAL TIME, FINAL TIME and a
 * typed TIME STEP (any positive number; Vensim's powers of two are offered as
 * suggestions). Results are always saved every TIME STEP. Shared by the Create
 * project dialog and the Model settings dialog in the editor.
 */
export function TimeBoundsFields({ draft, errors, onChange }: { draft: ModelSettingsDraft; errors: Partial<Record<ModelSettingsField, string>>; onChange: (field: ModelSettingsField, value: string) => void }) {
  const updateSetting = onChange;
  return (
    <fieldset className="dialog-fieldset">
      <legend>Time bounds</legend>
      <div className="dialog-field">
        <label htmlFor="project-time-unit">Units for Time</label>
        <select id="project-time-unit" className="dialog-select" value={draft.timeUnit} onChange={(event) => updateSetting("timeUnit", event.target.value)} aria-invalid={Boolean(errors.timeUnit)} aria-describedby={errors.timeUnit ? "project-time-unit-error" : undefined}>
          {TIME_UNITS.map((unit) => <option key={unit} value={unit}>{unit.charAt(0).toUpperCase() + unit.slice(1)}</option>)}
        </select>
        {errors.timeUnit ? <p className="dialog-field-error" id="project-time-unit-error" role="alert">{errors.timeUnit}</p> : null}
      </div>
      <div className="dialog-field-row">
        <div className="dialog-field">
          <label htmlFor="project-initial-time">INITIAL TIME</label>
          <Input id="project-initial-time" type="number" inputMode="decimal" value={draft.initialTime} onChange={(event) => updateSetting("initialTime", event.target.value)} aria-invalid={Boolean(errors.initialTime)} aria-describedby={errors.initialTime ? "project-initial-time-error" : undefined} />
          {errors.initialTime ? <p className="dialog-field-error" id="project-initial-time-error" role="alert">{errors.initialTime}</p> : null}
        </div>
        <div className="dialog-field">
          <label htmlFor="project-final-time">FINAL TIME</label>
          <Input id="project-final-time" type="number" inputMode="decimal" value={draft.finalTime} onChange={(event) => updateSetting("finalTime", event.target.value)} aria-invalid={Boolean(errors.finalTime)} aria-describedby={errors.finalTime ? "project-final-time-error" : undefined} />
          {errors.finalTime ? <p className="dialog-field-error" id="project-final-time-error" role="alert">{errors.finalTime}</p> : null}
        </div>
        <div className="dialog-field">
          <label htmlFor="project-time-step">TIME STEP</label>
          <Input id="project-time-step" type="number" inputMode="decimal" min="0" step="any" list="project-time-step-suggestions" value={draft.timeStep} onChange={(event) => updateSetting("timeStep", event.target.value)} aria-invalid={Boolean(errors.timeStep)} aria-describedby={errors.timeStep ? "project-time-step-error" : "project-time-step-help"} />
          <datalist id="project-time-step-suggestions">
            {TIME_STEP_OPTIONS.map((option) => <option key={option} value={String(option)} />)}
          </datalist>
          {errors.timeStep ? <p className="dialog-field-error" id="project-time-step-error" role="alert">{errors.timeStep}</p> : <span className="dialog-field-help" id="project-time-step-help">Any positive number. Powers of two (1, 0.5, 0.25…) land exactly on the time grid.</span>}
        </div>
      </div>
      <label className="dialog-checkbox">
        <input type="checkbox" checked readOnly disabled aria-describedby="project-saveper-help" />
        <span>Save results every TIME STEP</span>
      </label>
      <span className="dialog-field-help" id="project-saveper-help">SAVEPER always equals TIME STEP, so every step of the run is kept. You can change the time bounds later from the Simulate panel.</span>
    </fieldset>
  );
}
