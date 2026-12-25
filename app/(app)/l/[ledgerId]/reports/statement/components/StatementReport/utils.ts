import type { Account } from "@/lib/accounts/types";

/** The accounts with a balance of their own: any other takes postings in several currencies, which do not add up. */
export function withCurrency(accounts: readonly Account[]): (Account & { currency: string })[] {
  return accounts.filter((a): a is Account & { currency: string } => a.currency !== undefined);
}
