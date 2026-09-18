import { expect, it } from "vitest";
import { syncErrorMessage } from "./sync-error";
it("explains unsupported arrow targets without exposing database internals", () => {
  const message = syncErrorMessage('violates foreign key constraint "studio_edges_session_id_to_node_id_fkey"');
  expect(message).toContain("arrows pointing to flows");
  expect(message).not.toContain("fkey");
});
it("uses a neutral save failure for other errors", () => {
  expect(syncErrorMessage("secret internal database error")).toBe("Your latest changes could not be saved to the cloud.");
});
