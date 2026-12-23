import { describe, expect, it } from "vitest";
import { acct, entry, rate } from "@/server/domain/reports/fixtures";
import { nativeBalances } from "@/server/domain/reports/balances";
import { visibleEntries, visibleRates } from "@/server/domain/reports/scope";

describe("visibleEntries", () => {
  const entries = [
    entry({ id: "e1", seq: 1, at: "2026-03-01T12:00:00Z", lines: [["bank", "ARS", "100", "100"], ["sal", "ARS", "-100", "-100"]] }),
    entry({ id: "e2", seq: 2, at: "2026-03-20T12:00:00Z", lines: [["bank", "ARS", "50", "50"], ["sal", "ARS", "-50", "-50"]] }),
    entry({ id: "e3", seq: 3, at: "2026-03-05T12:00:00Z", kind: "REVERSAL", reverses: "e1", lines: [["bank", "ARS", "-100", "-100"], ["sal", "ARS", "100", "100"]] }),
  ];
  const recorded = new Map([
    ["op-e1", new Date("2026-03-01T13:00:00Z")],
    ["op-e2", new Date("2026-03-02T13:00:00Z")],
    ["op-e3", new Date("2026-03-09T13:00:00Z")],
  ]);

  it("leaves out entries dated after the instant (R17), future ones stay out of current balances", () => {
    expect(visibleEntries(entries, recorded, { asOf: new Date("2026-03-10T00:00:00Z") }).map((e) => e.id)).toEqual(["e1", "e3"]);
  });

  it("reproduces what was recorded at an earlier time (R18): a later reversal is absent", () => {
    const seen = visibleEntries(entries, recorded, { asOf: new Date("2026-03-31T00:00:00Z"), recordedUpTo: new Date("2026-03-03T00:00:00Z") });
    expect(seen.map((e) => e.id)).toEqual(["e1", "e2"]);
  });

  it("drops an entry whose operation has no recording time when a recorded cut-off is asked for", () => {
    expect(visibleEntries(entries, new Map(), { asOf: new Date("2026-03-31T00:00:00Z"), recordedUpTo: new Date("2026-03-31T00:00:00Z") })).toEqual([]);
  });
});

describe("visibleRates", () => {
  it("keeps only rates created by the recorded cut-off", () => {
    const rates = [rate("r1", "USDC", "ARS", "1000", "2026-03-01T00:00:00Z"), rate("r2", "USDC", "ARS", "1100", "2026-03-01T00:00:00Z", { created: "2026-03-08T00:00:00Z", supersedes: "r1" })];
    expect(visibleRates(rates, new Date("2026-03-05T00:00:00Z")).map((r) => r.id)).toEqual(["r1"]);
    expect(visibleRates(rates).map((r) => r.id)).toEqual(["r1", "r2"]);
  });
});

describe("nativeBalances", () => {
  const accounts = [acct("bank", "ASSET", { currency: "ARS", name: "Bank" }), acct("sal", "INCOME", { name: "Salary" }), acct("idle", "ASSET", { currency: "ARS", name: "Idle" })];

  it("sums native and functional per account, debit positive, ordered by kind then name", () => {
    const e = [entry({ id: "e1", seq: 1, at: "2026-03-01T12:00:00Z", lines: [["bank", "ARS", "100.50", "100.50"], ["sal", "ARS", "-100.50", "-100.50"]] })];
    expect(nativeBalances(e, accounts)).toEqual([
      { accountId: "bank", name: "Bank", kind: "ASSET", currency: "ARS", native: "100.5", functional: "100.5" },
      { accountId: "sal", name: "Salary", kind: "INCOME", native: "-100.5", functional: "-100.5" },
    ]);
  });

  it("nets a reversed pair to zero but still lists the account (R10)", () => {
    const e = [
      entry({ id: "e1", seq: 1, at: "2026-03-01T12:00:00Z", lines: [["bank", "ARS", "100", "100"], ["sal", "ARS", "-100", "-100"]] }),
      entry({ id: "e2", seq: 2, at: "2026-03-02T12:00:00Z", kind: "REVERSAL", reverses: "e1", lines: [["bank", "ARS", "-100", "-100"], ["sal", "ARS", "100", "100"]] }),
    ];
    const lines = nativeBalances(e, accounts);
    expect(lines.map((l) => [l.accountId, l.native, l.functional])).toEqual([["bank", "0", "0"], ["sal", "0", "0"]]);
  });

  it("omits accounts that never had a posting", () => {
    expect(nativeBalances([], accounts)).toEqual([]);
  });
});
