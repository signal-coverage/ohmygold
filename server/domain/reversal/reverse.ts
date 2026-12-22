import { DomainError } from "@/server/domain/errors";
import { assertPostable } from "@/server/domain/guards/postable";
import { UnknownAccountError } from "@/server/domain/ledger/balance-entry";
import type { Account, PlannedPosting, PostedEntry } from "@/server/domain/ledger/types";
import { type Lot, type LotConsumption, LotNotFoundError, restoreConsumptions } from "@/server/domain/lots/lots";
import { type Decimal, d } from "@/server/domain/money/decimal";
import { InsufficientBalanceError } from "@/server/domain/rules/types";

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
  consumptionsByOriginal: readonly LotConsumption[];
  /** Ids of lots the original entry created. */
  lotsCreatedByOriginal: readonly string[];
  lots: readonly Lot[];
  now: Date;
  timezone: string;
  /** Explicit backdating; must pass the period lock. */
  requestedEffectiveAt?: Date;
  ledgerStatus: "ACTIVE" | "ARCHIVED";
  lockedThrough?: string;
  accounts: ReadonlyMap<string, Account>;
  /** Code of the ledger functional currency. */
  functionalCode: string;
  /** Native balance per account right now; a reversal may not overdraw a non-functional asset account. */
  balances: ReadonlyMap<string, Decimal>;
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

  const effectiveAt = input.requestedEffectiveAt ?? input.now;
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

  const delta = new Map<string, Decimal>();
  for (const p of original.postings) delta.set(p.accountId, (delta.get(p.accountId) ?? d("0")).minus(p.amount));
  for (const account of touched) {
    const holdsForeign = account.kind === "ASSET" && !account.isSystem && account.currency !== input.functionalCode;
    if (!holdsForeign) continue;
    const available = input.balances.get(account.id) ?? d("0");
    const after = available.plus(delta.get(account.id) ?? d("0"));
    if (after.isNegative()) throw new InsufficientBalanceError(account.id, delta.get(account.id)?.abs() ?? d("0"), available);
  }

  const mirror = original.postings.map((p) => ({
    accountId: p.accountId,
    currency: p.currency,
    amount: p.amount.negated(),
    functionalAmount: p.functionalAmount.negated(),
    rate: p.rate,
  }));
  return { mirror, effectiveAt, effectiveDate, lotsAfter, lotsVoided: [...toVoid] };
}
