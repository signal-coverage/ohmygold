import { DomainError } from "@/server/domain/errors";
import { assertPostable } from "@/server/domain/guards/postable";
import { UnknownAccountError } from "@/server/domain/ledger/balance-entry";
import type { Account, PlannedPosting, PostedEntry } from "@/server/domain/ledger/types";
import { type Lot, type LotTake, LotNotFoundError, restoreConsumptions } from "@/server/domain/lots/lots";
import { d } from "@/server/domain/money/decimal";

export class AlreadyReversedError extends DomainError {
  constructor(entryId: string) {
    super("ALREADY_REVERSED", `Entry ${entryId} has already been reversed`);
  }
}

export class CannotReverseReversalError extends DomainError {
  constructor(entryId: string) {
    super("REVERSAL_OF_REVERSAL", `Entry ${entryId} is a reversal and cannot itself be reversed`);
  }
}

export class ReversalDateError extends DomainError {
  constructor(message: string) {
    super("REVERSAL_DATE_INVALID", message);
  }
}

export class LotInUseError extends DomainError {
  constructor(lotId: string) {
    super("LOT_IN_USE", `Lot ${lotId} was already consumed by a later operation; reverse that operation first`);
  }
}

export interface ReversalInput {
  original: PostedEntry;
  /** A reversal cannot itself be reversed. */
  originalIsReversal: boolean;
  /** A posting can be reversed once. */
  alreadyReversed: boolean;
  /** Lot consumptions made by the original entry. */
  consumptionsByOriginal: readonly LotTake[];
  /** Ids of lots the original entry created. */
  lotsCreatedByOriginal: readonly string[];
  lots: readonly Lot[];
  now: Date;
  timezone: string;
  /** Explicit date, between the original's date and now; must pass the period lock. */
  requestedEffectiveAt?: Date;
  ledgerStatus: "ACTIVE" | "ARCHIVED";
  lockedThrough?: string;
  accounts: ReadonlyMap<string, Account>;
}

export interface ReversalPlan {
  mirror: PlannedPosting[];
  effectiveAt: Date;
  effectiveDate: string;
  lotsAfter: Lot[];
  lotsVoided: string[];
}

/**
 * R2, R9, R12, R20: the exact mirror of an entry, dated today unless explicitly backdated into an open period.
 * It copies amounts and the original rate snapshot (never looks a rate up) and restores the lots it consumed.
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
    throw new ReversalDateError(`A reversal cannot be dated ${effectiveAt.toISOString()}, before the entry it reverses (${original.effectiveAt.toISOString()})`);
  }
  if (effectiveAt.getTime() > latest.getTime()) {
    throw new ReversalDateError(`A reversal cannot be dated in the future (${effectiveAt.toISOString()})`);
  }
  const touched = [...new Set(original.postings.map((p) => p.accountId))].map((id) => {
    const account = input.accounts.get(id);
    if (!account) throw new UnknownAccountError(id);
    return account;
  });
  const { effectiveDate } = assertPostable({
    effectiveAt,
    timezone: input.timezone,
    ledgerStatus: input.ledgerStatus,
    lockedThrough: input.lockedThrough,
    accounts: touched,
    isReversalMirror: true,
  });

  const restored = restoreConsumptions(input.lots, input.consumptionsByOriginal);
  const toVoid = new Set(input.lotsCreatedByOriginal);
  for (const lotId of toVoid) {
    const lot = restored.find((l) => l.id === lotId);
    if (!lot) throw new LotNotFoundError(lotId);
    if (!lot.qtyRemaining.equals(lot.qtyInitial)) throw new LotInUseError(lotId);
  }
  const lotsAfter = restored.map((l) =>
    toVoid.has(l.id) ? { ...l, qtyRemaining: d("0"), costRemainingFunctional: d("0"), voided: true } : l,
  );

  const mirror = original.postings.map((p) => ({
    accountId: p.accountId,
    currency: p.currency,
    amount: p.amount.negated(),
    functionalAmount: p.functionalAmount.negated(),
    rate: p.rate,
  }));
  return { mirror, effectiveAt, effectiveDate, lotsAfter, lotsVoided: [...toVoid] };
}
