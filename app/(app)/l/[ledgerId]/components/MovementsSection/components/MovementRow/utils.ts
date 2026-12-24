import type { WalletMovement } from "@/lib/wallet/types";

/** The category, if any, and where it happened: the account, or from one account to another. */
export function placeText({ direction, accountName, toAccountName, categoryName }: WalletMovement): string {
  const place = direction === "MOVE" ? `${accountName} → ${toAccountName}` : accountName;
  return categoryName === undefined ? place : `${categoryName} · ${place}`;
}
