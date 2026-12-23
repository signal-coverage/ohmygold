export function elsewhereText(count: number): string {
  return count === 1 ? "1 more problem was found elsewhere in the ledger." : `${count} more problems were found elsewhere in the ledger.`;
}
