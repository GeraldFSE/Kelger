// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { EquationEditor } from "./equation-editor";
import { checkExpression } from "@/lib/simulation";

afterEach(cleanup);

it.each(["stock", "inflow", "outflow", "input", "reference"] as const)("shows and inserts snake_case for a %s", async (role) => {
  const user = userEvent.setup();
  const change = vi.fn();
  render(<EquationEditor idPrefix="snake" name="Rate" hideName onNameChange={() => {}} unitsField={null} prefix="=" equationLabel="Rate equation" equation="" onEquationChange={change} onEquationCommit={() => {}} causes={[{ id: "progression", label: "Cancer Progression", role }]} />);
  const input = screen.getByRole("button", { name: "cancer_progression" });
  expect(screen.queryByText("Cancer Progression")).toBeNull();
  expect(input.title).toBe("Insert cancer_progression into the equation");
  await user.click(input);
  expect(change).toHaveBeenCalledExactlyOnceWith("cancer_progression");
});

it("updates missing-input highlighting from the draft and clears it on insertion", async () => {
  const user = userEvent.setup();
  const commit = vi.fn();
  render(<Editor initial="Time" onCommit={commit} />);
  const deaths = screen.getByRole("button", { name: "cancer_deaths" });
  expect(deaths.classList.contains("is-missing")).toBe(true);
  expect(screen.getByRole("button", { name: "time" }).classList.contains("is-missing")).toBe(false);
  const description = deaths.getAttribute("aria-describedby")!;
  expect(document.getElementById(description)?.textContent).toContain("Not used in equation");
  const field = screen.getByRole("textbox", { name: "Equation" });
  await user.clear(field);
  await user.click(deaths);
  await waitFor(() => expect(deaths.classList.contains("is-missing")).toBe(false));
  expect(screen.getByRole("button", { name: "time" }).classList.contains("is-missing")).toBe(true);
  expect(commit).not.toHaveBeenCalled();
});

function Editor({ initial, onCommit }: { initial: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(initial);
  const [issues, setIssues] = useState<string[]>([]);
  return <>
    <EquationEditor idPrefix="test" name="Rate" hideName onNameChange={() => {}} unitsField={null} prefix="=" equationLabel="Equation" equation={draft} onEquationChange={setDraft} onEquationCommit={() => {
      onCommit(draft);
      setIssues(!draft || !checkExpression(draft, new Set(["cancer_progression", "cancer_deaths", "time"])).ok ? ["Expected a value"] : []);
    }} equationIssues={issues} causes={[
      { id: "deaths", label: "Cancer deaths", role: "input" },
      { id: "__time__", label: "Time", role: "input" },
    ]} />
    <button type="button">Outside</button>
  </>;
}

it.each(["", "cancer_progression-"])("inserts into %j without blur-saving an incomplete equation", async (initial) => {
  const user = userEvent.setup();
  const commit = vi.fn();
  render(<Editor initial={initial} onCommit={commit} />);
  const field = screen.getByRole("textbox", { name: "Equation" }) as HTMLTextAreaElement;
  await user.click(field);
  field.setSelectionRange(initial.length, initial.length);
  await user.click(screen.getByRole("button", { name: "cancer_deaths" }));
  const expected = initial ? `${initial} cancer_deaths` : "cancer_deaths";
  await waitFor(() => expect(field.value).toBe(expected));
  expect(document.activeElement).toBe(field);
  expect(commit).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(field.selectionStart).toBe(expected.length);
  await user.click(screen.getByRole("button", { name: "Outside" }));
  expect(commit).toHaveBeenCalledExactlyOnceWith(expected);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("replaces selected text and supports keyboard input insertion without premature commits", async () => {
  const user = userEvent.setup();
  const commit = vi.fn();
  render(<Editor initial="cancer_progression / 2" onCommit={commit} />);
  const field = screen.getByRole("textbox", { name: "Equation" }) as HTMLTextAreaElement;
  await user.click(field);
  field.setSelectionRange(0, "cancer_progression".length);
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "cancer_deaths" }));
  expect(commit).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(document.activeElement).toBe(field));
  expect(field.value).toBe("cancer_deaths / 2");
  expect(commit).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(commit).toHaveBeenCalledExactlyOnceWith("cancer_deaths / 2");
});

it("still saves and validates when leaving the input list without inserting", async () => {
  const user = userEvent.setup();
  const commit = vi.fn();
  render(<Editor initial="cancer_progression-" onCommit={commit} />);
  await user.click(screen.getByRole("textbox", { name: "Equation" }));
  await user.tab();
  await user.tab();
  expect(commit).not.toHaveBeenCalled();
  await user.tab();
  expect(commit).toHaveBeenCalledExactlyOnceWith("cancer_progression-");
  expect(screen.getByRole("alert").textContent).toBe("Expected a value");
});
