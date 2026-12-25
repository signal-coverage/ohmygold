import { BalanceBelowZeroError } from "@/server/application/errors";
import type { LedgerTx } from "@/server/application/ports";
import { accountsGoingBelowZero } from "@/server/domain";

/**
 * Runs `work`, a write of the caller's unit of work, and refuses it when it leaves an account holding money below zero:
 * the error rolls the whole unit back. A `confirmed` request is not asked, and neither is a replay, which adds no entry.
 * `confirmed` is how the request was sent, never part of what it records.
 */
export async function refusingBelowZero<T>(tx: LedgerTx, options: { now: Date; confirmed?: boolean }, work: () => Promise<T>): Promise<T> {
  if (options.confirmed === true) return work();

  const before = await tx.entries.all();
  const result = await work();
  const after = await tx.entries.all();
  if (after.length === before.length) return result;

  const short = accountsGoingBelowZero({ before, after, accounts: await tx.accounts.all(), now: options.now });
  if (short.length > 0) throw new BalanceBelowZeroError(short);
  return result;
}
