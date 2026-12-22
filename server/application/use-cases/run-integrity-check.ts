import { LedgerNotFoundError } from "@/server/application/errors";
import { toChainRows } from "@/server/application/audit";
import type { Actor } from "@/server/application/ports";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { checkIntegrity, type IntegrityFinding } from "@/server/domain";

export interface RunIntegrityCheckInput {
  ledgerId: string;
  actor: Actor;
}

export interface IntegrityReport {
  /** Empty when the ledger is clean. */
  findings: IntegrityFinding[];
  checkedEntries: number;
  /** The audit row the check ended on, so a caller can say exactly which history it verified. */
  auditHead?: { seq: number; hash: string };
}

/**
 * Verifies every invariant of one ledger against its stored state (spec section 9). It is a single read at snapshot
 * isolation, so a concurrent write cannot make the entries, lots and audit trail disagree with each other mid-check.
 * Any member may run it, and an archived ledger can still be checked.
 */
export async function runIntegrityCheck(deps: UseCaseDeps, input: RunIntegrityCheckInput): Promise<IntegrityReport> {
  return deps.uow.run(
    { ledgerId: input.ledgerId, actor: input.actor, mode: "read" },
    async (tx) => {
      const ledger = await tx.ledgers.get();
      if (!ledger) throw new LedgerNotFoundError(input.ledgerId);
      const [accounts, entries, lots, stored, assertions, audit] = await Promise.all([
        tx.accounts.all(),
        tx.entries.all(),
        tx.lots.all(),
        tx.lots.allConsumptions(),
        tx.assertions.all(),
        tx.audit.all(),
      ]);

      const entryOfPosting = new Map(entries.flatMap((e) => e.postings.map((p) => [p.id, e.id] as const)));
      const consumptions = stored.map((c) => ({ lotId: c.lotId, entryId: entryOfPosting.get(c.postingId) ?? c.postingId, qty: c.qty, costFunctional: c.costFunctional }));
      const head = audit.at(-1);

      const findings = checkIntegrity({
        ledgerId: input.ledgerId,
        functional: ledger.functional,
        accounts,
        entries,
        assertions: assertions.map((a) => ({ accountId: a.accountId, asOf: a.asOf, nativeAmount: a.nativeAmount })),
        audit: toChainRows(input.ledgerId, audit),
        lots,
        consumptions,
      });
      return { findings, checkedEntries: entries.length, ...(head && { auditHead: { seq: head.seq, hash: head.hash } }) };
    },
    { isolation: "REPEATABLE_READ_READ_ONLY" },
  );
}
