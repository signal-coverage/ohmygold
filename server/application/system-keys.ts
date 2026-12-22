import { StoreInvariantError } from "@/server/application/errors";
import type { SystemAccounts } from "@/server/domain";

/** Stable keys of the accounts every ledger owns. Stored in `account.systemKey`. */
export const SYSTEM_KEYS = {
  openingBalances: "OPENING_BALANCES",
  realizedFxGain: "REALIZED_FX_GAIN",
  realizedFxLoss: "REALIZED_FX_LOSS",
  rounding: "ROUNDING",
  unreconciledDifference: "UNRECONCILED_DIFFERENCE",
  fees: "FEES_AND_TAXES",
  interestIncome: "INTEREST_INCOME",
} as const;

const FX_CLEARING_PREFIX = "FX_CLEARING:";

export function fxClearingKey(currencyCode: string): string {
  return `${FX_CLEARING_PREFIX}${currencyCode}`;
}

/** Resolves the posting rules' system accounts from a ledger's `systemKey -> accountId` map. */
export function systemAccountsFor(byKey: ReadonlyMap<string, string>): SystemAccounts {
  const need = (key: string): string => {
    const id = byKey.get(key);
    if (id === undefined) throw new StoreInvariantError(`the ledger has no system account "${key}"`);
    return id;
  };
  return {
    openingBalances: need(SYSTEM_KEYS.openingBalances),
    realizedFxGain: need(SYSTEM_KEYS.realizedFxGain),
    realizedFxLoss: need(SYSTEM_KEYS.realizedFxLoss),
    rounding: need(SYSTEM_KEYS.rounding),
    unreconciledDifference: need(SYSTEM_KEYS.unreconciledDifference),
    fees: need(SYSTEM_KEYS.fees),
    fxClearing: (code) => need(fxClearingKey(code)),
  };
}
