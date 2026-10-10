import { expect, it } from "vitest";
import { getNameValidationError, getPasswordConfirmationError, getPasswordValidationError, isCredentialError, isValidEmail } from "./auth-validation";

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

it("lists every missing password rule, and accepts a password that meets them all", () => {
  expect(getPasswordValidationError("abc")).toBe("Add 8 or more characters, an uppercase letter, a number, a special character.");
  expect(getPasswordValidationError("")).toBe("Add 8 or more characters, a lowercase letter, an uppercase letter, a number, a special character.");
  expect(getPasswordValidationError("Example1!")).toBeNull();
});

it("accepts trimmed addresses with a domain and rejects incomplete ones", () => {
  expect(isValidEmail(" learner@example.test ")).toBe(true);
  for (const value of ["", "learner", "learner@", "learner@example", "a b@example.test"]) expect(isValidEmail(value)).toBe(false);
});
