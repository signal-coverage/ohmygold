import { describe, expect, it } from "vitest";
import { StoreInvariantError } from "@/server/application/errors";
import { SYSTEM_ACCOUNT_SPECS, SYSTEM_KEYS, fxClearingKey, fxClearingSpec, systemAccountsFor } from "@/server/application/system-keys";

const byKey = new Map<string, string>([
  [SYSTEM_KEYS.openingBalances, "a-open"],
  [SYSTEM_KEYS.realizedFxGain, "a-gain"],
  [SYSTEM_KEYS.realizedFxLoss, "a-loss"],
  [SYSTEM_KEYS.rounding, "a-round"],
  [SYSTEM_KEYS.unreconciledDifference, "a-unrec"],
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
    });
    expect(system.fxClearing("USDC")).toBe("a-fx-usdc");
  });

  it("fails loudly when the ledger lacks a system account", () => {
    const missing = new Map(byKey);
    missing.delete(SYSTEM_KEYS.rounding);
    expect(() => systemAccountsFor(missing)).toThrow(StoreInvariantError);
    expect(() => systemAccountsFor(byKey).fxClearing("BTC")).toThrow(StoreInvariantError);
  });

  it("describes each system account with the kind the posting rules expect", () => {
    const kinds = Object.fromEntries(SYSTEM_ACCOUNT_SPECS.map((spec) => [spec.key, spec.kind]));
    expect(kinds).toEqual({
      [SYSTEM_KEYS.openingBalances]: "EQUITY",
      [SYSTEM_KEYS.realizedFxGain]: "INCOME",
      [SYSTEM_KEYS.realizedFxLoss]: "EXPENSE",
      [SYSTEM_KEYS.rounding]: "EXPENSE",
      [SYSTEM_KEYS.unreconciledDifference]: "EXPENSE",
      [SYSTEM_KEYS.expenses]: "EXPENSE",
      [SYSTEM_KEYS.income]: "INCOME",
    });
    expect(SYSTEM_ACCOUNT_SPECS.every((spec) => spec.currency === undefined)).toBe(true);
  });

  it("seeds no fee, tax or interest account", () => {
    const names = SYSTEM_ACCOUNT_SPECS.map((s) => s.name);
    for (const name of ["Comisiones", "Impuestos", "Intereses ganados"]) expect(names).not.toContain(name);
  });

  it("seeds an account for every key, once", () => {
    expect(SYSTEM_ACCOUNT_SPECS.map((spec) => spec.key).sort()).toEqual(Object.values(SYSTEM_KEYS).sort());
  });

  it("describes an FX clearing account as an asset held in its own currency", () => {
    expect(fxClearingSpec("USDC")).toMatchObject({ key: "FX_CLEARING:USDC", kind: "ASSET", currency: "USDC" });
  });
});
