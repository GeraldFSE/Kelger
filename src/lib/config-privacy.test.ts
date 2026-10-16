import { expect, it } from "vitest";
import config from "../../next.config";

it("does not log authentication Server Function arguments during development", () => {
  expect(config.logging === false || config.logging?.serverFunctions === false).toBe(true);
});
