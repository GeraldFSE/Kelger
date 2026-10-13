import { expect, it } from "vitest";
import { displayCollaborators, isOwnPresence } from "./presence-identity";
import type { AuthUser } from "./auth";
const user: AuthUser = { id: "account", name: "Alex", avatar: "fox", color: "#123456", email: "", source: "insforge" };
it("recognises the account and tab as the same presence without changing transport ids", () => {
  expect(isOwnPresence("account", "tab", "account")).toBe(true);
  expect(isOwnPresence("tab", "tab", "account")).toBe(true);
  expect(isOwnPresence("other", "tab", "account")).toBe(false);
});
it("shows one current profile instead of stale self and generic server avatars", () => {
  const others = { id: "other", label: "Sam", color: "#ffffff" };
  const result = displayCollaborators([{ id: "tab", label: "Guest", color: "#ffffff", isSelf: true }, { id: "account", label: "Member 3994", color: "#ffffff" }, others], user);
  expect(result).toEqual([{ id: "account", label: "Alex", color: "#123456", avatar: "fox", isSelf: true }, others]);
  expect(displayCollaborators([], user)[0].label).toBe("Alex");
});
it("shows one avatar for multiple tabs signed into the same account", () => {
  const firstTab = { id: "tab-a", accountId: "account-b", label: "Sam", color: "#123456" };
  const secondTab = { id: "tab-b", accountId: "account-b", label: "Sam", color: "#123456" };
  const other = { id: "account-c", accountId: "account-c", label: "Jo", color: "#abcdef" };
  expect(displayCollaborators([firstTab, secondTab, other], user).map(member => member.label)).toEqual(["Alex", "Sam", "Jo"]);
});
