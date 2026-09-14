import { describe, expect, it } from "vitest";
import { activeNodeMention } from "./assistant-mentions";

describe("activeNodeMention", () => {
  it("opens on @ and filters multiword node names", () => {
    expect(activeNodeMention("@", 1)).toEqual({ start: 0, end: 1, query: "" });
    expect(activeNodeMention("Check @New stock", 16)).toEqual({ start: 6, end: 16, query: "New stock" });
  });
  it("uses the caret position and ignores email addresses", () => {
    expect(activeNodeMention("@Stock later", 6)).toEqual({ start: 0, end: 6, query: "Stock" });
    expect(activeNodeMention("user@example.com", 16)).toBeNull();
    expect(activeNodeMention("@Stock\nnext", 11)).toBeNull();
  });
});
