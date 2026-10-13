// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TimeBoundsFields } from "@/components/studio/time-bounds-fields";
import { DEFAULT_MODEL_SETTINGS, TIME_STEP_OPTIONS, toModelSettingsDraft, validateModelSettings, type ModelSettingsDraft, type ModelSettingsField, type ModelSettingsValidation } from "@/lib/model-settings";

afterEach(cleanup);

/** The same wiring as the Create project and Model settings dialogs: edit a draft, validate on save. */
function Harness({ onSave }: { onSave: (result: ModelSettingsValidation) => void }) {
  const [draft, setDraft] = useState<ModelSettingsDraft>(toModelSettingsDraft(DEFAULT_MODEL_SETTINGS));
  const [errors, setErrors] = useState<Partial<Record<ModelSettingsField, string>>>({});
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      const result = validateModelSettings(draft);
      setErrors(result.ok ? {} : result.errors);
      onSave(result);
    }}>
      <TimeBoundsFields draft={draft} errors={errors} onChange={(field, value) => setDraft((current) => ({ ...current, [field]: value }))} />
      <button type="submit">Save</button>
    </form>
  );
}

describe("TIME STEP field", () => {
  it("keeps default time bounds collapsed in the create-project form until expanded", async () => {
    const user = userEvent.setup();
    render(<TimeBoundsFields draft={toModelSettingsDraft(DEFAULT_MODEL_SETTINGS)} errors={{}} onChange={() => {}} collapsible />);
    const accordion = document.querySelector(".dialog-time-bounds-accordion");
    expect(accordion?.hasAttribute("open")).toBe(false);
    expect(screen.getByText("Default · Month · 0–100 · step 1")).toBeTruthy();
    expect(accordion?.querySelector(".dialog-time-bounds-fields")?.children.length).toBeGreaterThan(0);
    await user.click(screen.getByText("Time bounds"));
    expect(screen.getByRole("combobox", { name: "Units for Time" })).toBeTruthy();
  });

  it("uses the shadcn time-unit dropdown and updates from its menu", async () => {
    const onChange = vi.fn();
    render(<TimeBoundsFields draft={toModelSettingsDraft(DEFAULT_MODEL_SETTINGS)} errors={{}} onChange={onChange} />);
    const user = userEvent.setup();
    const trigger = screen.getByRole("combobox", { name: "Units for Time" });
    expect(trigger.classList.contains("dialog-select-trigger")).toBe(true);
    Object.defineProperty(Element.prototype, "hasPointerCapture", { configurable: true, value: () => false });
    Object.defineProperty(Element.prototype, "setPointerCapture", { configurable: true, value: () => {} });
    Object.defineProperty(Element.prototype, "releasePointerCapture", { configurable: true, value: () => {} });
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: () => {} });
    await user.click(trigger);
    await user.click(screen.getByRole("option", { name: "Year" }));
    expect(onChange).toHaveBeenCalledWith("timeUnit", "year");
  });

  it("is a typed number input with the Vensim powers of two as suggestions", () => {
    render(<TimeBoundsFields draft={toModelSettingsDraft(DEFAULT_MODEL_SETTINGS)} errors={{}} onChange={() => {}} />);
    const step = screen.getByLabelText("TIME STEP");
    expect(step.tagName).toBe("INPUT");
    expect(step).toHaveProperty("type", "number");
    expect(step.getAttribute("step")).toBe("any");
    const suggestions = document.getElementById(step.getAttribute("list") ?? "");
    expect([...(suggestions?.querySelectorAll("option") ?? [])].map((option) => Number(option.getAttribute("value")))).toEqual([...TIME_STEP_OPTIONS]);
    expect(step.getAttribute("aria-describedby")).toBe("project-time-step-help");
    expect(screen.getByText(/Use any positive step/)).toBeTruthy();
    expect(document.getElementById("project-time-step-help")?.parentElement?.classList.contains("dialog-fieldset")).toBe(true);
  });

  it("accepts a typed step that is not a power of two", async () => {
    const saved: ModelSettingsValidation[] = [];
    render(<Harness onSave={(result) => saved.push(result)} />);
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("TIME STEP"));
    await user.type(screen.getByLabelText("TIME STEP"), "0.1");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(saved.at(-1)).toEqual({ ok: true, settings: { ...DEFAULT_MODEL_SETTINGS, timeStep: 0.1 } });
  });

  it("explains a step that does not divide the window and marks the field invalid", async () => {
    const saved: ModelSettingsValidation[] = [];
    render(<Harness onSave={(result) => saved.push(result)} />);
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("FINAL TIME"));
    await user.type(screen.getByLabelText("FINAL TIME"), "10");
    await user.clear(screen.getByLabelText("TIME STEP"));
    await user.type(screen.getByLabelText("TIME STEP"), "0.3");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(saved.at(-1)?.ok).toBe(false);
    expect(screen.getByRole("alert").textContent).toContain("whole multiple of TIME STEP (0.3)");
    expect(screen.getByLabelText("FINAL TIME").getAttribute("aria-invalid")).toBe("true");
  });

  it("rejects a zero step with a message on the TIME STEP field", async () => {
    render(<Harness onSave={() => {}} />);
    const user = userEvent.setup();
    const step = screen.getByLabelText("TIME STEP");
    await user.clear(step);
    await user.type(step, "0");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(step.getAttribute("aria-invalid")).toBe("true");
    expect(step.getAttribute("aria-describedby")).toBe("project-time-step-error");
    expect(screen.getByRole("alert").textContent).toBe("TIME STEP must be greater than zero.");
  });
});
