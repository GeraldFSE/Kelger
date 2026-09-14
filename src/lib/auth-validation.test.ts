import { expect, it } from "vitest";
import { getNameValidationError, getPasswordConfirmationError, isCredentialError } from "./auth-validation";

it("highlights rejected credentials but not connection or rate-limit errors", () => {
  expect(isCredentialError("Invalid credentials")).toBe(true);
  expect(isCredentialError("Email or password is incorrect.")).toBe(true);
  expect(isCredentialError("Too many requests")).toBe(false);
  expect(isCredentialError("Could not connect")).toBe(false);
});

it("requires a nonblank bounded name and accepts international names", () => {
  expect(getNameValidationError("   ")).toBe("Enter your name.");
  expect(getNameValidationError("n".repeat(81))).not.toBeNull();
  expect(getNameValidationError(" 李 明 ")).toBeNull();
});
it("requires an exact password confirmation without trimming", () => {
  expect(getPasswordConfirmationError("Example1!", "")).toBe("Confirm your password.");
  expect(getPasswordConfirmationError("Example1!", "Example1! ")).toBe("Passwords do not match.");
  expect(getPasswordConfirmationError("Example1!", "Example1!")).toBeNull();
});
