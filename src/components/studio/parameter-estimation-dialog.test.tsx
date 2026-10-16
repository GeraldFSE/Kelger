// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ParameterEstimationDialog } from "./parameter-estimation-dialog";
import type { EstimationSnapshot } from "@/lib/estimation";

const snapshot: EstimationSnapshot = { revision: 7, settings: { initialTime: 0, finalTime: 4, timeStep: 0.25, savePer: 0.25, timeUnit: "month" }, nodes: [
  { id: "tank", label: "Tank", kind: "stock", initialValue: 0, units: "people", x: 0, y: 0, detail: "" },
  { id: "cloud", label: "Source", kind: "cloud", x: 0, y: 0, detail: "" },
  { id: "rate", label: "Rate", kind: "variable", equation: "2", units: "people/month", x: 0, y: 0, detail: "" },
], edges: [{ id: "flow", label: "Inflow", kind: "flow", from: "cloud", to: "tank", equation: "Rate", units: "people/month" }, { id: "causal", from: "rate", to: "flow" }] };
afterEach(cleanup);
async function mount(canEdit = true) {
  const onApply = vi.fn(async () => {}), onClose = vi.fn();
  const props = { accountId: crypto.randomUUID(), projectId: "project", snapshot, canEdit, onClose, onGetSnapshot: async () => snapshot, onApply };
  const view = render(<ParameterEstimationDialog {...props} />);
  await screen.findByText("Saved on this device");
  return { ...view, onApply, onClose, props, user: userEvent.setup() };
}

describe("parameter estimation workspace", () => {
  it("enters observations, compares the baseline, fits a real model and explicitly applies the result", async () => {
    const { user, onApply } = await mount();
    await user.click(screen.getByRole("button", { name: "Add series" }));
    await user.type(screen.getByLabelText("Time row 1"), "1");
    await user.type(screen.getByLabelText("Observed value row 1"), "4");
    await user.click(screen.getByRole("button", { name: "Compare baseline" }));
    await screen.findByText("Baseline comparison ready.");
    expect(screen.getByRole("img", { name: /Tank: observed data, baseline/ })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await user.click(screen.getByRole("checkbox", { name: "Estimate Rate" }));
    await user.clear(screen.getByLabelText("Rate max")); await user.type(screen.getByLabelText("Rate max"), "10");
    await user.click(screen.getByRole("button", { name: "Run estimation" }));
    await screen.findByText("Converged");
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByRole("img", { name: /Tank: observed data, baseline and fitted model/ })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Apply estimated parameters" }));
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
    expect(onApply.mock.calls[0]).toBeDefined();
  });
  it("maps a pasted interval flow table and retains rows when validation fails", async () => {
    const { user } = await mount();
    await user.selectOptions(screen.getByLabelText("Model element"), "flow");
    await user.click(screen.getByRole("button", { name: "Add series" }));
    await user.selectOptions(screen.getByLabelText("Measurement"), "total");
    fireEvent.paste(screen.getByLabelText("Time row 1"), { clipboardData: { getData: () => "0\t1\t4\n1\t2\t4" } });
    const dialog = screen.getByRole("dialog", { name: "Map observation columns" });
    await user.click(within(dialog).getByRole("button", { name: "Import rows" }));
    expect((screen.getByLabelText("Observed value row 2") as HTMLInputElement).value).toBe("4");
    await user.clear(screen.getByLabelText("End time row 1")); await user.type(screen.getByLabelText("End time row 1"), "5");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("alert").textContent).toContain("End must follow start");
    expect((screen.getByLabelText("Observed value row 2") as HTMLInputElement).value).toBe("4");
  });
  it("cancels before a pending snapshot resolves and ignores late completion", async () => {
    const { user, rerender, props } = await mount();
    await user.click(screen.getByRole("button", { name: "Add series" }));
    await user.type(screen.getByLabelText("Time row 1"), "1"); await user.type(screen.getByLabelText("Observed value row 1"), "4");
    let resolve!: (value: EstimationSnapshot) => void;
    rerender(<ParameterEstimationDialog {...props} onGetSnapshot={() => new Promise(r => { resolve = r; })} />);
    await user.click(screen.getByRole("button", { name: "Compare baseline" }));
    await user.click(screen.getByRole("button", { name: "Cancel estimation" }));
    resolve(snapshot);
    await screen.findByText("Estimation cancelled. Your data and settings are kept.");
    expect(screen.queryByText("Baseline comparison ready.")).toBeNull();
  });
  it("prevents applying read-only or stale results and restores saved reports for inspection", async () => {
    const { user, rerender, props, onApply, unmount } = await mount(false);
    await user.click(screen.getByRole("button", { name: "Add series" }));
    await user.type(screen.getByLabelText("Time row 1"), "1"); await user.type(screen.getByLabelText("Observed value row 1"), "4");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await user.click(screen.getByRole("checkbox", { name: "Estimate Rate" }));
    await user.click(screen.getByRole("button", { name: "Run estimation" }));
    await screen.findByText("Converged");
    expect((screen.getByRole("button", { name: "Apply estimated parameters" }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<ParameterEstimationDialog {...props} canEdit snapshot={{ ...snapshot, revision: 8 }} />);
    await screen.findByText(/The model, observations or settings changed/);
    expect((screen.getByRole("button", { name: "Apply estimated parameters" }) as HTMLButtonElement).disabled).toBe(true);
    expect(onApply).not.toHaveBeenCalled();
    unmount();
    render(<ParameterEstimationDialog {...props} canEdit />);
    await screen.findByText(/Saved result restored for inspection/);
    await user.click(screen.getByRole("button", { name: "3. Results" }));
    expect((screen.getByRole("button", { name: "Apply estimated parameters" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
