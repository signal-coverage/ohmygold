/** A count of things, never an amount. */
export function countText(count: number): string {
  return new Intl.NumberFormat("en-US").format(count);
}
