import { describe, expect, it } from "vitest";
import { d } from "@/server/domain/money/decimal";
import { ARS, DAY, USDC, acct, rate } from "@/server/domain/reports/fixtures";
import { netWorth } from "@/server/domain/reports/net-worth";
import { valueAmount } from "@/server/domain/reports/valuation";
import type { BalanceLine } from "@/server/domain/reports/balances";

const POLICY = { source: "MANUAL", maxAgeMs: 7 * DAY };
const AS_OF = new Date("2026-03-10T23:59:59.999Z");

const line = (accountId: string, kind: BalanceLine["kind"], currency: string | undefined, native: string): BalanceLine => ({
  accountId,
  name: accountId,
  kind,
  ...(currency !== undefined && { currency }),
  native,
  functional: native,
});

describe("valueAmount", () => {
  const rates = [rate("r1", "USDC", "ARS", "1200.5", "2026-03-09T00:00:00Z")];

  it("converts at the latest rate and rounds half-even to the target scale", () => {
    const valued = valueAmount(rates, d("0.333333"), "USDC", "ARS", AS_OF, POLICY, 2);
    expect(valued).toMatchObject({ value: "400.17", rate: { origin: "TABLE", rateId: "r1" } });
  });

  it("is the identity for the same currency", () => {
    expect(valueAmount([], d("10.005"), "ARS", "ARS", AS_OF, POLICY, 2)).toMatchObject({ value: "10.00" });
  });

  it("reports the reason instead of throwing when a rate is missing or stale", () => {
    expect(valueAmount([], d("1"), "USDC", "ARS", AS_OF, POLICY, 2)).toEqual({ unvalued: "RATE_NOT_FOUND" });
    expect(valueAmount(rates, d("1"), "USDC", "ARS", new Date("2026-04-10T00:00:00Z"), POLICY, 2)).toEqual({ unvalued: "RATE_STALE" });
  });

  it("never uses a rate from another source or from the future", () => {
    expect(valueAmount([rate("x", "USDC", "ARS", "999", "2026-03-09T00:00:00Z", { source: "BNA" })], d("1"), "USDC", "ARS", AS_OF, POLICY, 2)).toEqual({ unvalued: "RATE_NOT_FOUND" });
    expect(valueAmount([rate("y", "USDC", "ARS", "999", "2026-03-11T00:00:00Z")], d("1"), "USDC", "ARS", AS_OF, POLICY, 2)).toEqual({ unvalued: "RATE_NOT_FOUND" });
  });
});

describe("netWorth", () => {
  const accounts = [
    acct("bank-ars", "ASSET", { currency: "ARS" }),
    acct("bank-usdc", "ASSET", { currency: "USDC" }),
    acct("card", "LIABILITY", { currency: "ARS" }),
    acct("sal", "INCOME"),
    acct("clr", "ASSET", { currency: "USDC", system: true }),
    acct("zero", "ASSET", { currency: "ARS" }),
  ];
  const rates = [rate("r1", "USDC", "ARS", "1200", "2026-03-09T00:00:00Z")];
  const base = (balances: BalanceLine[], over: { rates?: typeof rates; display?: typeof ARS } = {}) =>
    netWorth({ accounts, balances, display: over.display ?? ARS, rates: over.rates ?? rates, asOf: AS_OF, policy: POLICY });

  it("values each asset at the closing rate, subtracts liabilities and labels the basis", () => {
    const report = base([line("bank-ars", "ASSET", "ARS", "1000"), line("bank-usdc", "ASSET", "USDC", "100"), line("card", "LIABILITY", "ARS", "-300")]);
    expect(report).toMatchObject({ displayCurrency: "ARS", basis: { rateSource: "MANUAL", valuation: "closing rate" }, total: "120700.00", complete: true, unvalued: [] });
    expect(report.asOf).toBe("2026-03-10T23:59:59.999Z");
    expect(report.lines.map((l) => [l.accountId, l.value])).toEqual([["bank-ars", "1000.00"], ["bank-usdc", "120000.00"], ["card", "-300.00"]]);
    expect(report.lines[1]).toMatchObject({ currency: "USDC", native: "100", rate: "1200", rateOrigin: "TABLE" });
  });

  it("labels a rate derived from the inverse pair", () => {
    const report = base([line("bank-usdc", "ASSET", "USDC", "2")], { rates: [rate("r2", "ARS", "USDC", "0.001", "2026-03-09T00:00:00Z")] });
    expect(report.lines[0]).toMatchObject({ rate: "1000", rateOrigin: "DERIVED", value: "2000.00" });
  });

  it("keeps a stale or missing rate out of the total and says so", () => {
    const stale = [rate("old", "USDC", "ARS", "1000", "2026-02-01T00:00:00Z")];
    const report = base([line("bank-ars", "ASSET", "ARS", "500"), line("bank-usdc", "ASSET", "USDC", "10")], { rates: stale });
    expect(report.complete).toBe(false);
    expect(report.total).toBe("500.00");
    expect(report.unvalued).toEqual([{ accountId: "bank-usdc", currency: "USDC", at: "2026-03-10T23:59:59.999Z", reason: "RATE_STALE" }]);
    expect(report.lines[1]).toEqual({ accountId: "bank-usdc", name: "bank-usdc", kind: "ASSET", currency: "USDC", native: "10" });
    expect(base([line("bank-usdc", "ASSET", "USDC", "10")], { rates: [] }).unvalued[0]?.reason).toBe("RATE_NOT_FOUND");
  });

  it("totals the rounded lines so the report foots", () => {
    const flat = [rate("one", "USDC", "ARS", "1", "2026-03-09T00:00:00Z")];
    const three = ["a", "b", "c"].map((id) => acct(id, "ASSET", { currency: "USDC" }));
    const report = netWorth({ accounts: three, balances: three.map((a) => line(a.id, "ASSET", "USDC", "0.015")), display: ARS, rates: flat, asOf: AS_OF, policy: POLICY });
    expect(report.lines.map((l) => l.value)).toEqual(["0.02", "0.02", "0.02"]);
    expect(report.total).toBe("0.06");
  });

  it("skips system, income and zero lines", () => {
    const report = base([line("bank-ars", "ASSET", "ARS", "10"), line("clr", "ASSET", "USDC", "5"), line("sal", "INCOME", undefined, "-10"), line("zero", "ASSET", "ARS", "0")]);
    expect(report.lines.map((l) => l.accountId)).toEqual(["bank-ars"]);
    expect(report.total).toBe("10.00");
  });

  it("reports in a display currency other than the functional one", () => {
    const report = base([line("bank-ars", "ASSET", "ARS", "1200")], { display: USDC, rates: [rate("r3", "USDC", "ARS", "1200", "2026-03-09T00:00:00Z")] });
    expect(report).toMatchObject({ displayCurrency: "USDC", total: "1.000000" });
    expect(report.lines[0]).toMatchObject({ rate: "0.000833333333333333", rateOrigin: "DERIVED" });
  });
});
