import { DomainError } from "@/server/domain/errors";
import { Decimal, d } from "@/server/domain/money/decimal";
import type { Currency } from "@/server/domain/money/money";
import { figureText } from "@/server/domain/money/number-format";
import { identityRate } from "@/server/domain/rates/rates";
import type { Account, PlannedPosting } from "@/server/domain/ledger/types";

export class UnbalancedEntryError extends DomainError {
  constructor(residue: Decimal, limit: Decimal) {
    super("ENTRY_UNBALANCED", `El asiento difiere en ${figureText(residue.toFixed())} en moneda funcional (redondeo permitido: ${figureText(limit.toFixed())})`);
  }
}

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

export interface BalanceOptions {
  functional: Currency;
  roundingAccountId: string;
  accounts: ReadonlyMap<string, Account>;
}

/**
 * R1, R3: validates currencies, requires native amounts to net to zero per non-functional currency,
 * and books a functional residue of at most one minor unit per posting to the Rounding account.
 */
export function balanceEntry(postings: readonly PlannedPosting[], opts: BalanceOptions): PlannedPosting[] {
  if (postings.length === 0) return [];

  for (const posting of postings) {
    const account = opts.accounts.get(posting.accountId);
    if (!account) throw new UnknownAccountError(posting.accountId);
    const holdsOneCurrency = account.kind === "ASSET" || account.kind === "LIABILITY";
    if (holdsOneCurrency && account.currency !== posting.currency.code) {
      throw new AccountCurrencyMismatchError(account.id, account.currency, posting.currency.code);
    }
  }

  const nativeByCurrency = new Map<string, Decimal>();
  for (const posting of postings) {
    if (posting.currency.code === opts.functional.code) continue;
    nativeByCurrency.set(posting.currency.code, (nativeByCurrency.get(posting.currency.code) ?? d("0")).plus(posting.amount));
  }
  for (const [code, net] of nativeByCurrency) {
    if (!net.isZero()) throw new CurrencyNettingError(code, net);
  }

  const residue = postings.reduce((sum, posting) => sum.plus(posting.functionalAmount), d("0"));
  const minorUnit = new Decimal(10).pow(-opts.functional.scale);
  const limit = minorUnit.times(postings.length);
  if (!residue.isFinite()) throw new UnbalancedEntryError(residue, limit);
  if (residue.isZero()) return [...postings];
  if (residue.abs().greaterThan(limit)) throw new UnbalancedEntryError(residue, limit);

  const rounding: PlannedPosting = {
    accountId: opts.roundingAccountId,
    currency: opts.functional,
    amount: residue.negated(),
    functionalAmount: residue.negated(),
    rate: identityRate(postings[0].rate.effectiveAt),
  };
  return [...postings, rounding];
}
