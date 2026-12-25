import { DomainError } from "@/server/domain/errors";
import { assertPostable } from "@/server/domain/guards/postable";
import { UnknownAccountError } from "@/server/domain/ledger/balance-entry";
import type { Account, PlannedPosting, PostedEntry } from "@/server/domain/ledger/types";

export class AlreadyReversedError extends DomainError {
  constructor(entryId: string) {
    super("ALREADY_REVERSED", `El asiento ${entryId} ya fue anulado`);
  }
}

export class CannotReverseReversalError extends DomainError {
  constructor(entryId: string) {
    super("REVERSAL_OF_REVERSAL", `El asiento ${entryId} es una anulación y no se puede anular`);
  }
}

export class ReversalDateError extends DomainError {
  constructor(message: string) {
    super("REVERSAL_DATE_INVALID", message);
  }
}

export interface ReversalInput {
  original: PostedEntry;
  /** A reversal cannot itself be reversed. */
  originalIsReversal: boolean;
  /** A posting can be reversed once. */
  alreadyReversed: boolean;
  now: Date;
  /** Between the original's date and now; must pass the period lock. */
  requestedEffectiveAt?: Date;
  ledgerStatus: "ACTIVE" | "ARCHIVED";
  lockedThrough?: string;
  accounts: ReadonlyMap<string, Account>;
}

export interface ReversalPlan {
  mirror: PlannedPosting[];
  effectiveAt: Date;
  effectiveDate: string;
}

/**
 * R2, R9, R12: the exact mirror of an entry, dated `requestedEffectiveAt`, in an open period. Without one it takes now, or
 * the original's own instant when that is later; callers ask for the original's date unless it is locked
 * (`reversalDateFor`). It copies amounts and the original rate snapshot (never looks a rate up).
 */
export function planReversal(input: ReversalInput): ReversalPlan {
  const { original } = input;
  if (input.originalIsReversal) throw new CannotReverseReversalError(original.id);
  if (input.alreadyReversed) throw new AlreadyReversedError(original.id);

  // A reversal is never dated before its original (the books would hold the mirror without it) nor after now (the original
  // would stay in effect while shown as reversed). A future-dated original is mirrored at its own instant.
  const latest = new Date(Math.max(input.now.getTime(), original.effectiveAt.getTime()));
  const effectiveAt = input.requestedEffectiveAt ?? latest;
  if (effectiveAt.getTime() < original.effectiveAt.getTime()) {
    throw new ReversalDateError(`Una anulación no puede tener fecha ${effectiveAt.toISOString()}, anterior al asiento que anula (${original.effectiveAt.toISOString()})`);
  }
  if (effectiveAt.getTime() > latest.getTime()) {
    throw new ReversalDateError(`Una anulación no puede tener fecha futura (${effectiveAt.toISOString()})`);
  }
  const touched = [...new Set(original.postings.map((p) => p.accountId))].map((id) => {
    const account = input.accounts.get(id);
    if (!account) throw new UnknownAccountError(id);
    return account;
  });
  const { effectiveDate } = assertPostable({
    effectiveAt,
    ledgerStatus: input.ledgerStatus,
    lockedThrough: input.lockedThrough,
    accounts: touched,
    isReversalMirror: true,
  });

  const mirror = original.postings.map((p) => ({
    accountId: p.accountId,
    currency: p.currency,
    amount: p.amount.negated(),
    functionalAmount: p.functionalAmount.negated(),
    rate: p.rate,
  }));
  return { mirror, effectiveAt, effectiveDate };
}
