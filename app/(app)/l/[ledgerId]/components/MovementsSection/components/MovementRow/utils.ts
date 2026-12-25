import type { WalletMovement } from "@/lib/wallet/types";

/** The category, unless it already is the title, and where it happened: the account, or from one account to another. */
export function placeText({ description, direction, accountName, toAccountName, categoryName }: WalletMovement): string {
  const place = direction === "MOVE" ? `${accountName} → ${toAccountName}` : accountName;
  return categoryName === undefined || categoryName === description ? place : `${categoryName} · ${place}`;
}
