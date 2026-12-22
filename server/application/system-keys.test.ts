import { describe, expect, it } from "vitest";
import { StoreInvariantError } from "@/server/application/errors";
import { SYSTEM_KEYS, fxClearingKey, systemAccountsFor } from "@/server/application/system-keys";

const byKey = new Map<string, string>([
  [SYSTEM_KEYS.openingBalances, "a-open"],
  [SYSTEM_KEYS.realizedFxGain, "a-gain"],
  [SYSTEM_KEYS.realizedFxLoss, "a-loss"],
  [SYSTEM_KEYS.rounding, "a-round"],
  [SYSTEM_KEYS.unreconciledDifference, "a-unrec"],
  [SYSTEM_KEYS.fees, "a-fees"],
  [fxClearingKey("USDC"), "a-fx-usdc"],
]);

describe("system account keys", () => {
  it("names FX clearing accounts by currency code", () => {
    expect(fxClearingKey("USDC")).toBe("FX_CLEARING:USDC");
  });

  it("keeps every seeded key distinct", () => {
    const keys = Object.values(SYSTEM_KEYS);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("maps keys to the account ids the posting rules expect", () => {
    const system = systemAccountsFor(byKey);
    expect(system).toMatchObject({
      openingBalances: "a-open",
      realizedFxGain: "a-gain",
      realizedFxLoss: "a-loss",
      rounding: "a-round",
      unreconciledDifference: "a-unrec",
      fees: "a-fees",
    });
    expect(system.fxClearing("USDC")).toBe("a-fx-usdc");
  });

  it("fails loudly when the ledger lacks a system account", () => {
    const missing = new Map(byKey);
    missing.delete(SYSTEM_KEYS.rounding);
    expect(() => systemAccountsFor(missing)).toThrow(StoreInvariantError);
    expect(() => systemAccountsFor(byKey).fxClearing("BTC")).toThrow(StoreInvariantError);
  });
});
