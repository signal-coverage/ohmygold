import { describe, expect, it } from "vitest";
import { StoreInvariantError } from "@/server/application/errors";
import { Decimal, d } from "@/server/domain";
import { fromDbDecimal, fromSeq, toDbDecimal, toSeq } from "@/server/infrastructure/prisma/mappers";

describe("decimals at the database boundary", () => {
  it("writes plain text, never scientific notation", () => {
    expect(toDbDecimal(d("0.000000000000000001"))).toBe("0.000000000000000001");
    expect(new Decimal("1e-18").toString()).toBe("1e-18");
    expect(toDbDecimal(new Decimal("1e-18"))).toBe("0.000000000000000001");
    expect(toDbDecimal(d("12345678901234567890.123456789012345678"))).toBe("12345678901234567890.123456789012345678");
    expect(toDbDecimal(d("-5"))).toBe("-5");
  });

  it("reads numeric text back exactly, trailing zeros included", () => {
    expect(fromDbDecimal("1.000000000000000000").toFixed()).toBe("1");
    expect(fromDbDecimal("0.000000000000000001").toFixed()).toBe("0.000000000000000001");
    expect(fromDbDecimal("12345678901234567890.123456789012345678").toFixed()).toBe("12345678901234567890.123456789012345678");
  });
});

describe("seq", () => {
  it("converts between bigint and number inside the safe range", () => {
    expect(toSeq(BigInt(0))).toBe(0);
    expect(toSeq(BigInt(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
    expect(fromSeq(42)).toBe(BigInt(42));
  });

  it("refuses a seq that a JS number cannot hold exactly", () => {
    expect(() => toSeq(BigInt(Number.MAX_SAFE_INTEGER) + BigInt(1))).toThrow(StoreInvariantError);
  });

  it("refuses a non-integer or negative seq going in", () => {
    expect(() => fromSeq(1.5)).toThrow(StoreInvariantError);
    expect(() => fromSeq(-1)).toThrow(StoreInvariantError);
  });
});
