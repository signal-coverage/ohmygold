import { DomainError } from "@/server/domain/errors";
import { type Decimal, d } from "@/server/domain/money/decimal";
import { figureText } from "@/server/domain/money/number-format";
import type { Account, PlannedPosting } from "@/server/domain/ledger/types";

export class CurrencyNettingError extends DomainError {
  constructor(currencyCode: string, net: Decimal) {
    super("CURRENCY_NOT_NETTED", `Los importes en ${currencyCode} suman ${figureText(net.toFixed())} y deberían sumar 0`);
  }
}

export class AccountCurrencyMismatchError extends DomainError {
  constructor(accountId: string, expected: string | undefined, actual: string) {
    super("ACCOUNT_CURRENCY_MISMATCH", `La cuenta ${accountId} es en ${expected ?? "ninguna moneda"} y recibió un movimiento en ${actual}`);
  }
}

export class UnknownAccountError extends DomainError {
  constructor(accountId: string) {
    super("ACCOUNT_UNKNOWN", `Cuenta desconocida: ${accountId}`);
  }
}

/** R1, R3: validates account currencies and requires the amounts to net to zero in each currency separately. */
export function balanceEntry(postings: readonly PlannedPosting[], accounts: ReadonlyMap<string, Account>): PlannedPosting[] {
  const netByCurrency = new Map<string, Decimal>();
  for (const posting of postings) {
    const account = accounts.get(posting.accountId);
    if (!account) throw new UnknownAccountError(posting.accountId);
    const holdsOneCurrency = account.kind === "ASSET" || account.kind === "LIABILITY";
    if (holdsOneCurrency && account.currency !== posting.currency.code) {
      throw new AccountCurrencyMismatchError(account.id, account.currency, posting.currency.code);
    }
    netByCurrency.set(posting.currency.code, (netByCurrency.get(posting.currency.code) ?? d("0")).plus(posting.amount));
  }
  for (const [code, net] of netByCurrency) {
    if (!net.isZero()) throw new CurrencyNettingError(code, net);
  }
  return [...postings];
}
