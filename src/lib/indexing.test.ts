import { expect, it } from "vitest";
import config from "../../next.config";
import robots from "../app/robots";

it("instructs crawlers not to index any response, without blocking link previews", async () => {
  expect(await config.headers!()).toContainEqual({ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] });
  expect(robots()).toEqual({ rules: { userAgent: "*", allow: "/" } });
});
