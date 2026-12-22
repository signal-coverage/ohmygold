import { describe, expect, it } from "vitest";
import { DomainError } from "@/server/domain/errors";

describe("DomainError", () => {
  it("carries a stable code and the subclass name", () => {
    class FooError extends DomainError {}
    const e = new FooError("FOO", "bad");
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBe("FOO");
    expect(e.message).toBe("bad");
    expect(e.name).toBe("FooError");
  });
});
