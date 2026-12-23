import type { Currency } from "@/server/domain";

export interface SystemCurrency extends Currency {
  name: string;
}

/**
 * The catalog the database ships (migration `write_side` seeds the same rows; `seed-currencies.db.test.ts` keeps the two equal).
 * Read it where no ledger is in scope yet, such as the picker for a new ledger's functional currency.
 */
export const SYSTEM_CURRENCIES: readonly SystemCurrency[] = [
  { code: "ARS", name: "Argentine Peso", kind: "FIAT", scale: 2 },
  { code: "USD", name: "US Dollar", kind: "FIAT", scale: 2 },
  { code: "EUR", name: "Euro", kind: "FIAT", scale: 2 },
  { code: "BRL", name: "Brazilian Real", kind: "FIAT", scale: 2 },
  { code: "USDC", name: "USD Coin", kind: "CRYPTO", scale: 6 },
  { code: "USDT", name: "Tether", kind: "CRYPTO", scale: 6 },
  { code: "BTC", name: "Bitcoin", kind: "CRYPTO", scale: 8 },
  { code: "ETH", name: "Ether", kind: "CRYPTO", scale: 18 },
];
