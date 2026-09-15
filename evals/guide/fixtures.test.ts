import { describe, expect, it } from "vitest";

import { diagnoseModel, sortDiagnostics } from "@/lib/model-diagnostics";
import { diagnoseTask } from "@/lib/task-keys";

import { FIXTURES, type FixtureId } from "./fixtures";

/** The same combination the route (and the eval runner) builds the prompt from. */
function topDiagnostic(id: FixtureId) {
  const fixture = FIXTURES[id];
  return sortDiagnostics([...diagnoseModel(fixture.nodes, fixture.edges), ...diagnoseTask("inventory-v1", fixture.nodes, fixture.edges)])[0];
}

// Each scenario assumes the guide is shown a particular "most important finding".
// Pinning it here means a change to the diagnostics rules shows up as a test
// failure instead of silently changing what the eval measures.
describe("eval fixtures", () => {
  it.each<[FixtureId, string]>([
    ["bare_stock", "stock_missing_initial"],
    ["cld_two_var", "task:cld_missing_inventory"],
    ["cld_open_loop", "task:cld_missing_loop"],
    ["cld_reinforcing", "task:cld_missing_balancing_loop"],
    ["cld_complete", "task:cld_ready_for_sfd"],
    ["sfd_open_loop", "task:missing_adjustment_loop"],
    ["sfd_bad_reference", "equation_unknown_reference"],
  ])("%s surfaces %s first", (id, code) => {
    expect(topDiagnostic(id)?.code).toBe(code);
  });

  it("sfd_complete has no errors or warnings", () => {
    const top = topDiagnostic("sfd_complete");
    expect(top === undefined || top.severity === "info").toBe(true);
  });
});
