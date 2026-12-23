/** Zero for a currency the ledger does not know: `formatDecimal` then shows the digits as they came. */
export function scaleOf(currencies: readonly { code: string; scale: number }[], code: string): number {
  return currencies.find((c) => c.code === code)?.scale ?? 0;
}
