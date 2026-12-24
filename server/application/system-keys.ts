import { StoreInvariantError } from "@/server/application/errors";
import type { AccountKind, SystemAccounts } from "@/server/domain";

/** Stable keys of the accounts every ledger owns. Stored in `account.systemKey`. */
export const SYSTEM_KEYS = {
  openingBalances: "OPENING_BALANCES",
  realizedFxGain: "REALIZED_FX_GAIN",
  realizedFxLoss: "REALIZED_FX_LOSS",
  rounding: "ROUNDING",
  unreconciledDifference: "UNRECONCILED_DIFFERENCE",
  /** The key predates the split into Fees and Taxes and is stored, so it stays; the account is named "Comisiones". */
  fees: "FEES_AND_TAXES",
  taxes: "TAXES",
  interestIncome: "INTEREST_INCOME",
  /** Where labelled spending and income are posted: the category is a label on the movement, not an account. */
  expenses: "EXPENSES",
  income: "INCOME",
} as const;

/** System accounts accept any date: a backdated entry must never be refused because the account is "too new". */
export const SYSTEM_ACCOUNT_OPENED_AT = "1900-01-01";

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

export interface SystemAccountSpec {
  key: string;
  name: string;
  kind: AccountKind;
  subtype: string;
  /** Only FX clearing accounts are held in a currency. */
  currency?: string;
}

/** The accounts `CreateLedger` seeds. FX clearing accounts are created lazily, one per currency. */
export const SYSTEM_ACCOUNT_SPECS: readonly SystemAccountSpec[] = [
  { key: SYSTEM_KEYS.openingBalances, name: "Saldos iniciales", kind: "EQUITY", subtype: "SYSTEM" },
  { key: SYSTEM_KEYS.realizedFxGain, name: "Ganancia por diferencia de cambio", kind: "INCOME", subtype: "SYSTEM" },
  { key: SYSTEM_KEYS.realizedFxLoss, name: "Pérdida por diferencia de cambio", kind: "EXPENSE", subtype: "SYSTEM" },
  { key: SYSTEM_KEYS.rounding, name: "Redondeo", kind: "EXPENSE", subtype: "SYSTEM" },
  { key: SYSTEM_KEYS.unreconciledDifference, name: "Diferencia sin conciliar", kind: "EXPENSE", subtype: "SYSTEM" },
  { key: SYSTEM_KEYS.fees, name: "Comisiones", kind: "EXPENSE", subtype: "SYSTEM" },
  { key: SYSTEM_KEYS.taxes, name: "Impuestos", kind: "EXPENSE", subtype: "TAXES" },
  { key: SYSTEM_KEYS.interestIncome, name: "Intereses ganados", kind: "INCOME", subtype: "SYSTEM" },
  { key: SYSTEM_KEYS.expenses, name: "Gastos", kind: "EXPENSE", subtype: "SYSTEM" },
  { key: SYSTEM_KEYS.income, name: "Ingresos", kind: "INCOME", subtype: "SYSTEM" },
];

export function fxClearingSpec(currencyCode: string): SystemAccountSpec {
  return { key: fxClearingKey(currencyCode), name: `Cambio de moneda ${currencyCode}`, kind: "ASSET", subtype: "SYSTEM", currency: currencyCode };
}
