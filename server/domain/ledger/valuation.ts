import { roundHalfEven } from "@/server/domain/money/decimal";
import type { Currency, Money } from "@/server/domain/money/money";
import { InvalidRateError, type RateSnapshot } from "@/server/domain/rates/rates";
import type { PlannedPosting } from "@/server/domain/ledger/types";

/** Builds a posting whose functionalAmount = round_half_even(amount x rate, functional scale). */
export function valuePosting(input: {
  accountId: string;
  /** Signed: debits positive, credits negative. */
  amount: Money;
  functional: Currency;
  rate: RateSnapshot;
}): PlannedPosting {
  const { accountId, amount, functional, rate } = input;
  const sameCurrency = amount.currency.code === functional.code;
  if (sameCurrency && !rate.rate.equals(1)) {
    throw new InvalidRateError(`Un movimiento en ${functional.code}, la moneda funcional, debe usar el tipo de cambio 1`);
  }
  return {
    accountId,
    currency: amount.currency,
    amount: amount.amount,
    functionalAmount: sameCurrency ? amount.amount : roundHalfEven(amount.amount.times(rate.rate), functional.scale),
    rate,
  };
}
