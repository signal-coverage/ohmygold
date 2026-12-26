import { BalanceBelowZeroError } from "@/server/application/errors";
import type { LedgerTx } from "@/server/application/ports";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { accountsGoingBelowZero } from "@/server/domain";

/**
 * Runs `work`, a write of the caller's unit of work, and refuses it when it leaves an account holding money below zero:
 * the error rolls the whole unit back. A `confirmed` request is not asked, and neither is a replay, which adds no entry.
 * `confirmed` is how the request was sent, never part of what it records.
 *
 * `work` must write through the `deps` it is given: their wall clock stands still at the instant the balances are judged
 * at. The real one moves, and a reversal dated "now" a moment later would be left out of today's balance.
 */
export async function refusingBelowZero<T>(
  tx: LedgerTx,
  options: { deps: UseCaseDeps; confirmed?: boolean },
  work: (deps: UseCaseDeps) => Promise<T>,
): Promise<T> {
  const { clock } = options.deps;
  const now = clock.wallNow();
  const deps: UseCaseDeps = { ...options.deps, clock: { now: () => clock.now(), wallNow: () => now } };
  if (options.confirmed === true) return work(deps);

  const before = await tx.entries.all();
  const result = await work(deps);
  const after = await tx.entries.all();
  if (after.length === before.length) return result;

  const short = accountsGoingBelowZero({ before, after, accounts: await tx.accounts.all(), now });
  if (short.length > 0) throw new BalanceBelowZeroError(short);
  return result;
}
