export const PASSWORD_REQUIREMENTS = [
  { id: "length", label: "8 or more characters", test: (value: string) => value.length >= 8 },
  { id: "lowercase", label: "A lowercase letter", test: (value: string) => /[a-z]/.test(value) },
  { id: "uppercase", label: "An uppercase letter", test: (value: string) => /[A-Z]/.test(value) },
  { id: "number", label: "A number", test: (value: string) => /\d/.test(value) },
  { id: "special", label: "A special character", test: (value: string) => /[^A-Za-z0-9]/.test(value) },
] as const;

export function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function getPasswordValidationError(value: string) {
  const missing = PASSWORD_REQUIREMENTS.filter((requirement) => !requirement.test(value));
  return missing.length ? `Add ${missing.map((requirement) => requirement.label.toLowerCase()).join(", ")}.` : null;
}
