import { describe, expect, it } from "vitest";
import { bundleIsStale } from "../lib/freshBundle";

describe("bundleIsStale", () => {
  it("is stale only when both versions are known and differ", () => {
    expect(bundleIsStale("2.41.0", "2.40.0")).toBe(true);
    expect(bundleIsStale("2.41.0", "2.41.0")).toBe(false);
    expect(bundleIsStale(null, "2.41.0")).toBe(false); // the server has not answered yet
    expect(bundleIsStale("2.41.0", "")).toBe(false); // nothing baked in (dev, tests): never reload
    expect(bundleIsStale(undefined, "2.41.0")).toBe(false);
  });
});
