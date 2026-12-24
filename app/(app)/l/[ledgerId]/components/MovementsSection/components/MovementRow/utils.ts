import type { WalletMovement } from "@/lib/wallet/types";

/** Where it happened: from one account to another, or the category and the account. */
export function placeText({ direction, accountName, toAccountName, categoryName }: WalletMovement): string {
  if (direction === "MOVE") return `${accountName} → ${toAccountName}`;
  return categoryName === undefined ? accountName : `${categoryName} · ${accountName}`;
}
