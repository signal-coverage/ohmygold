import { afterEach, describe, expect, it, vi } from "vitest";
import { getDeps } from "@/server/api/composition";

afterEach(() => vi.unstubAllEnvs());

describe("getDeps", () => {
  it("fails with a clear message when DATABASE_URL is missing", () => {
    vi.stubEnv("DATABASE_URL", "");
    expect(() => getDeps()).toThrow(/DATABASE_URL/);
  });
});
