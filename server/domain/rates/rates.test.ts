import { describe, expect, it } from "vitest";
import { d } from "@/server/domain/money/decimal";
import {
  InvalidRateError,
  RateNotFoundError,
  StaleRateError,
  identityRate,
  lookupRate,
  overrideRate,
  type ExchangeRate,
} from "@/server/domain/rates/rates";

const DAY = 24 * 60 * 60 * 1000;
const at = (iso: string) => new Date(iso);

function row(id: string, rate: string, effectiveAt: string, extra: Partial<ExchangeRate> = {}): ExchangeRate {
  return {
    id,
    base: "USD",
    quote: "ARS",
    rate: d(rate),
    effectiveAt: at(effectiveAt),
    source: "MEP",
    sourceType: "MANUAL",
    createdAt: at(effectiveAt),
    ...extra,
  };
}

const q = { base: "USD", quote: "ARS", at: at("2026-03-10T12:00:00Z"), source: "MEP", maxAgeMs: 7 * DAY };

describe("lookupRate", () => {
  it("picks the latest rate at or before the query instant", () => {
    const rates = [row("r1", "1000", "2026-03-01T00:00:00Z"), row("r2", "1100", "2026-03-09T00:00:00Z")];
    const snap = lookupRate(rates, q);
    expect(snap.rate.toString()).toBe("1100");
    expect(snap.origin).toBe("TABLE");
    expect(snap.rateId).toBe("r2");
    expect(snap.source).toBe("MEP");
  });

  it("never uses a rate dated after the query instant", () => {
    const rates = [row("r1", "1000", "2026-03-08T00:00:00Z"), row("future", "9999", "2026-03-11T00:00:00Z")];
    expect(lookupRate(rates, q).rateId).toBe("r1");
  });

  it("ignores rows of another source", () => {
    const rates = [row("r1", "1000", "2026-03-08T00:00:00Z"), row("r2", "1500", "2026-03-09T00:00:00Z", { source: "OFFICIAL" })];
    expect(lookupRate(rates, q).rateId).toBe("r1");
  });

  it("excludes a row that another row supersedes, even if it is newer by effectiveAt", () => {
    const rates = [
      row("a", "1200", "2026-03-09T00:00:00Z"),
      row("b", "1000", "2026-03-05T00:00:00Z", { supersedesId: "a" }),
    ];
    expect(lookupRate(rates, q).rateId).toBe("b");
  });

  it("breaks an effectiveAt tie with the later createdAt", () => {
    const rates = [
      row("old", "1000", "2026-03-09T00:00:00Z", { createdAt: at("2026-03-09T01:00:00Z") }),
      row("new", "1010", "2026-03-09T00:00:00Z", { createdAt: at("2026-03-09T02:00:00Z") }),
    ];
    expect(lookupRate(rates, q).rateId).toBe("new");
  });

  it("rejects a rate older than maxAgeMs", () => {
    expect(() => lookupRate([row("r1", "1000", "2026-03-01T00:00:00Z")], q)).toThrow(StaleRateError);
  });

  it("rejects when no rate exists", () => {
    expect(() => lookupRate([], q)).toThrow(RateNotFoundError);
  });

  it("derives the inverse of a stored pair and flags it DERIVED", () => {
    const stored = row("inv", "0.001", "2026-03-09T00:00:00Z", { base: "ARS", quote: "USD" });
    const snap = lookupRate([stored], q);
    expect(snap.rate.toString()).toBe("1000");
    expect(snap.origin).toBe("DERIVED");
    expect(snap.rateId).toBe("inv");
  });

  it("rounds a derived inverse to 18 decimals half-even", () => {
    const stored = row("inv", "3", "2026-03-09T00:00:00Z", { base: "ARS", quote: "USD" });
    expect(lookupRate([stored], q).rate.toString()).toBe("0.333333333333333333");
  });

  it("returns the identity rate when base equals quote", () => {
    const snap = lookupRate([], { ...q, quote: "USD" });
    expect(snap.rate.toString()).toBe("1");
    expect(snap.source).toBe("IDENTITY");
  });
});

describe("overrideRate", () => {
  it("builds a USER_OVERRIDE snapshot", () => {
    const snap = overrideRate({ rate: "1250.5", at: at("2026-03-10T00:00:00Z"), source: "EXECUTED", reason: "price paid" });
    expect(snap.origin).toBe("USER_OVERRIDE");
    expect(snap.rate.toString()).toBe("1250.5");
  });

  it("requires a reason and a positive rate", () => {
    const base = { at: at("2026-03-10T00:00:00Z"), source: "EXECUTED" };
    expect(() => overrideRate({ ...base, rate: "1", reason: "  " })).toThrow(InvalidRateError);
    expect(() => overrideRate({ ...base, rate: "0", reason: "x" })).toThrow(InvalidRateError);
    expect(() => overrideRate({ ...base, rate: "-5", reason: "x" })).toThrow(InvalidRateError);
  });
});

describe("identityRate", () => {
  it("is rate 1 from source IDENTITY", () => {
    const snap = identityRate(at("2026-03-10T00:00:00Z"));
    expect([snap.rate.toString(), snap.source, snap.origin]).toEqual(["1", "IDENTITY", "TABLE"]);
  });
});
