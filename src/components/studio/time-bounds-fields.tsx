"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronDown } from "lucide-react";
import { TIME_STEP_OPTIONS, TIME_UNITS, type ModelSettingsDraft, type ModelSettingsField } from "@/lib/model-settings";

/**
 * Vensim-style "Time bounds": Units for Time, INITIAL TIME, FINAL TIME and a
 * typed TIME STEP (any positive number; Vensim's powers of two are offered as
 * suggestions). Results are always saved every TIME STEP. Shared by the Create
 * project dialog and the Model settings dialog in the editor.
 */
export function TimeBoundsFields({ draft, errors, onChange, collapsible = false }: { draft: ModelSettingsDraft; errors: Partial<Record<ModelSettingsField, string>>; onChange: (field: ModelSettingsField, value: string) => void; collapsible?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const updateSetting = onChange;
  const hasErrors = Object.values(errors).some(Boolean);
  const fields = (
    <>
      <div className="dialog-field">
        <label htmlFor="project-time-unit">Units for Time</label>
        <Select value={draft.timeUnit} onValueChange={(value) => updateSetting("timeUnit", value)}>
          <SelectTrigger id="project-time-unit" className="dialog-select-trigger" aria-invalid={Boolean(errors.timeUnit)} aria-describedby={errors.timeUnit ? "project-time-unit-error" : undefined}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="dialog-select-content">
            {TIME_UNITS.map((unit) => <SelectItem key={unit} value={unit} className="dialog-select-item">{unit.charAt(0).toUpperCase() + unit.slice(1)}</SelectItem>)}
          </SelectContent>
        </Select>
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
          {errors.timeStep ? <p className="dialog-field-error" id="project-time-step-error" role="alert">{errors.timeStep}</p> : null}
        </div>
      </div>
      <span className="dialog-field-help dialog-field-row-help" id="project-time-step-help">Use any positive step. Powers of two (1, 0.5, 0.25…) land exactly on the time grid.</span>
      <label className="dialog-checkbox">
        <input type="checkbox" checked readOnly disabled aria-describedby="project-saveper-help" />
        <span>Save results every TIME STEP</span>
      </label>
      <span className="dialog-field-help" id="project-saveper-help">SAVEPER always equals TIME STEP, so every step of the run is kept. You can change the time bounds later from the Simulate panel.</span>
    </>
  );

  if (collapsible) {
    return (
      <details className="dialog-time-bounds-accordion t-accordion" open={expanded || hasErrors} onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary>
          <span className="dialog-time-bounds-accordion-title">Time bounds</span>
          <span className="dialog-time-bounds-accordion-value">Default · {draft.timeUnit.charAt(0).toUpperCase() + draft.timeUnit.slice(1)} · {draft.initialTime}–{draft.finalTime} · step {draft.timeStep}</span>
          <ChevronDown className="dialog-time-bounds-accordion-caret t-accordion-icon" size={16} aria-hidden="true" />
        </summary>
        <div className="dialog-time-bounds-fields" role="group" aria-label="Time bounds settings">{fields}</div>
      </details>
    );
  }

  return <fieldset className="dialog-fieldset"><legend>Time bounds</legend>{fields}</fieldset>;
}
