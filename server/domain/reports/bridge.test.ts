import { describe, expect, it } from "vitest";
import { d } from "@/server/domain/money/decimal";
import { bookIdentity, bookIdentityHolds } from "@/server/domain/reports/book-identity";
import { netWorthBridge } from "@/server/domain/reports/bridge";
import { ARS, DAY, USDC, acct, entry, rate } from "@/server/domain/reports/fixtures";

const TZ = "America/Argentina/Buenos_Aires";
const POLICY = { source: "MANUAL", maxAgeMs: 120 * DAY };

const accounts = [
  acct("bank", "ASSET", { currency: "ARS" }),
  acct("usdc", "ASSET", { currency: "USDC" }),
  acct("clearing", "ASSET", { currency: "USDC", systemKey: "FX_CLEARING:USDC" }),
  acct("salary", "INCOME", { name: "Salary" }),
  acct("food", "EXPENSE", { name: "Food" }),
  acct("fxg", "INCOME", { name: "Realized FX gain", systemKey: "REALIZED_FX_GAIN" }),
  acct("fxl", "EXPENSE", { name: "Realized FX loss", systemKey: "REALIZED_FX_LOSS" }),
  acct("opening", "EQUITY", { systemKey: "OPENING_BALANCES" }),
];

// Opening 10000 ARS, salary 5000, food 1000, 10 USDC bought at 1000, 4 USDC sold at 1200 (cost 1000 each), rate moves to 1250.
const entries = [
  entry({ id: "e1", seq: 1, at: "2026-01-05T15:00:00Z", lines: [["bank", "ARS", "10000", "10000"], ["opening", "ARS", "-10000", "-10000"]] }),
  entry({ id: "e2", seq: 2, at: "2026-02-01T15:00:00Z", lines: [["bank", "ARS", "5000", "5000"], ["salary", "ARS", "-5000", "-5000"]] }),
  entry({ id: "e3", seq: 3, at: "2026-02-05T15:00:00Z", lines: [["food", "ARS", "1000", "1000"], ["bank", "ARS", "-1000", "-1000"]] }),
  entry({ id: "e4", seq: 4, at: "2026-02-10T15:00:00Z", lines: [["usdc", "USDC", "10", "10000"], ["bank", "ARS", "-10000", "-10000"]] }),
  entry({ id: "e5", seq: 5, at: "2026-03-10T15:00:00Z", lines: [["usdc", "USDC", "-4", "-4000"], ["bank", "ARS", "4800", "4800"], ["fxg", "ARS", "-800", "-800"]] }),
];
const rates = [
  rate("r0", "USDC", "ARS", "1000", "2026-01-01T00:00:00Z"),
  rate("r1", "USDC", "ARS", "1000", "2026-02-01T00:00:00Z"),
  rate("r2", "USDC", "ARS", "1100", "2026-02-27T12:00:00Z"),
  rate("r3", "USDC", "ARS", "1200", "2026-03-10T00:00:00Z"),
  rate("r4", "USDC", "ARS", "1250", "2026-03-31T00:00:00Z"),
];
const base = { entries, accounts, timezone: TZ, from: "2026-01-01", to: "2026-03-31", functional: ARS, display: ARS, rates, policy: POLICY, now: new Date("2026-12-31T00:00:00Z") };

describe("bookIdentity", () => {
  it("splits functional postings so book = income - expenses + realizedFx + equityAndOpening", () => {
    const i = bookIdentity(entries, accounts);
    expect(i.book.toFixed()).toBe("14800");
    expect([i.income, i.expenses, i.realizedFx, i.equityAndOpening].map((v) => v.toFixed())).toEqual(["5000", "1000", "800", "10000"]);
    expect(bookIdentityHolds(i)).toBe(true);
  });

  it("breaks when one posting is off by a minor unit", () => {
    const tampered = entries.map((e) => (e.id === "e3" ? { ...e, postings: e.postings.map((p, n) => (n === 0 ? { ...p, functionalAmount: d("1000.01") } : p)) } : e));
    expect(bookIdentityHolds(bookIdentity(tampered, accounts))).toBe(false);
  });

  it("puts the residue of system asset accounts on the equity side", () => {
    const residue = entry({ id: "e9", seq: 9, at: "2026-03-11T15:00:00Z", lines: [["clearing", "USDC", "0", "5"], ["opening", "ARS", "0", "-5"]] });
    expect(bookIdentityHolds(bookIdentity([...entries, residue], accounts))).toBe(true);
  });
});

describe("netWorthBridge", () => {
  it("reconciles income, spending, realized FX, opening balances and unrealized FX to the change in net worth", () => {
    const bridge = netWorthBridge(base);
    expect(bridge).toMatchObject({
      currency: "ARS",
      opening: "0.00",
      closing: "16300.00",
      lines: { income: "5000.00", expenses: "1000.00", realizedFx: "800.00", equityAndOpening: "10000.00", unrealizedFxChange: "1500.00" },
      reconciles: true,
      complete: true,
      unvalued: [],
    });
    expect(bridge.lines.translationDifference).toBeUndefined();
  });

  it("starts from the market net worth at the end of the day before `from`", () => {
    const bridge = netWorthBridge({ ...base, from: "2026-03-01" });
    // End of February: bank 4000 + 10 USDC at 1100. Change over March: sale (+800 realized) and the rate move.
    expect(bridge.opening).toBe("15000.00");
    expect(bridge.closing).toBe("16300.00");
    expect(bridge.lines).toMatchObject({ income: "0.00", expenses: "0.00", realizedFx: "800.00", equityAndOpening: "0.00", unrealizedFxChange: "500.00" });
    expect(bridge.reconciles).toBe(true);
  });

  it("adds a labelled translation difference in a display currency", () => {
    const bridge = netWorthBridge({ ...base, display: USDC });
    expect(bridge).toMatchObject({
      currency: "USDC",
      opening: "0.000000",
      closing: "13.040000",
      lines: { income: "5.000000", expenses: "1.000000", realizedFx: "0.666667", equityAndOpening: "10.000000", unrealizedFxChange: "1.200000", translationDifference: "-2.826667" },
      reconciles: true,
      complete: true,
    });
    const { income, expenses, realizedFx, equityAndOpening, unrealizedFxChange, translationDifference } = bridge.lines;
    const sum = d(income).minus(expenses).plus(realizedFx).plus(equityAndOpening).plus(unrealizedFxChange!).plus(translationDifference!);
    expect(sum.toFixed(6)).toBe(d(bridge.closing).minus(bridge.opening).toFixed(6));
  });

  it("does not turn an unvalued holding into an unrealized loss", () => {
    const bridge = netWorthBridge({ ...base, rates: [rates[0]!], policy: { source: "MANUAL", maxAgeMs: 7 * DAY } });
    expect(bridge.closing).toBe("8800.00");
    expect(bridge.lines.unrealizedFxChange).toBeNull();
    expect(bridge.reconciles).toBe(false);
    expect(bridge.complete).toBe(false);
    const inUsdc = netWorthBridge({ ...base, display: USDC, rates: [rates[0]!], policy: { source: "MANUAL", maxAgeMs: 7 * DAY } });
    expect(inUsdc.lines.unrealizedFxChange).toBeNull();
    expect(inUsdc.lines.translationDifference).toBeNull();
  });

  it("closes a period that is still running at now, not at its last day", () => {
    const future = entry({ id: "e6", seq: 6, at: "2026-03-20T15:00:00Z", lines: [["food", "ARS", "100", "100"], ["bank", "ARS", "-100", "-100"]] });
    const now = new Date("2026-03-15T12:00:00Z");
    const bridge = netWorthBridge({ ...base, entries: [...entries, future], now });
    expect(bridge.closingAt).toBe(now.toISOString());
    // Bank 8800 + 6 USDC at the 1200 rate known on the 15th: not the 1250 of the 31st, nor the 100 not yet spent.
    expect(bridge.closing).toBe("16000.00");
    expect(bridge.lines.expenses).toBe("1000.00");
    expect(bridge).toMatchObject({ reconciles: true, complete: true });
  });

  it("says so when a closing rate is missing instead of inventing one", () => {
    const bridge = netWorthBridge({ ...base, rates: [rates[0]!], policy: { source: "MANUAL", maxAgeMs: 7 * DAY } });
    expect(bridge.complete).toBe(false);
    expect(bridge.unvalued.length).toBeGreaterThan(0);
    expect(bridge.unvalued[0]).toMatchObject({ currency: "USDC", reason: "RATE_STALE" });
  });
});
