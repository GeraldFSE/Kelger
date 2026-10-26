// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ChartVariablePicker } from "./chart-variable-picker";

afterEach(cleanup);

const options = [
  { id: "stock", label: "Healthy Population", kind: "stock" as const, units: "People" },
  { id: "flow", label: "Births", kind: "flow" as const, units: "People/Year" },
];

it("keeps graph options collapsed until opened and reports the selected count", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<ChartVariablePicker options={options} selectedIds={["stock"]} onChange={onChange} />);

  const accordion = screen.getByText("Variables to graph").closest("details")!;
  expect(accordion.open).toBe(false);
  expect(screen.getByText("1 of 2 selected")).toBeTruthy();
  expect(screen.getByLabelText("Births People/Year").closest("details")?.open).toBe(false);

  await user.click(screen.getByText("Variables to graph"));
  expect(accordion.open).toBe(true);
  await user.click(screen.getByLabelText("Births People/Year"));
  expect(onChange).toHaveBeenCalledWith(["stock", "flow"]);
});
