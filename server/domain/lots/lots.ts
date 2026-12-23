import { DomainError } from "@/server/domain/errors";
import { type Decimal, roundHalfEven } from "@/server/domain/money/decimal";
import type { Currency } from "@/server/domain/money/money";
import { figureText } from "@/server/domain/money/number-format";

const UNIT_COST_SCALE = 18;

export interface Lot {
  id: string;
  /** The account that holds the units; lots never span accounts. */
  accountId: string;
  currency: string;
  /** When the units were first acquired. Orders FIFO consumption and is kept when a lot moves between accounts. */
  acquiredAt: Date;
  /** When this account started holding the units: the acquisition date, or the transfer date for a moved lot. */
  heldSince: Date;
  qtyInitial: Decimal;
  qtyRemaining: Decimal;
  /** Informational (18 dp). Costing uses costRemainingFunctional so no cent is ever left behind. */
  unitCostFunctional: Decimal;
  costRemainingFunctional: Decimal;
  sourcePostingRef: string;
  voided: boolean;
}

/** What a FIFO pass takes from one lot. */
export interface LotTake {
  lotId: string;
  qty: Decimal;
  costFunctional: Decimal;
}

/** A take plus the posting of the same entry that drains the account (`posting#<index>`), so it can be persisted with its posting. */
export interface LotConsumption extends LotTake {
  postingRef: string;
}

export class InvalidQuantityError extends DomainError {
  constructor(qty: Decimal) {
    super("QTY_INVALID", `La cantidad debe ser mayor que cero y se recibió ${figureText(qty.toFixed())}`);
  }
}

export class InsufficientLotsError extends DomainError {
  constructor(accountId: string, currency: string, wanted: Decimal, available: Decimal) {
    super("LOTS_INSUFFICIENT", `No se pueden retirar ${figureText(wanted.toFixed())} ${currency} de la cuenta ${accountId}: sus lotes solo tienen ${figureText(available.toFixed())}`);
  }
}

export class LotNotFoundError extends DomainError {
  constructor(lotId: string) {
    super("LOT_NOT_FOUND", `No se encontró el lote ${lotId}`);
  }
}

export function newLot(input: {
  id: string;
  accountId: string;
  currency: string;
  acquiredAt: Date;
  /** Defaults to `acquiredAt`; a lot received by transfer is held since the transfer date. */
  heldSince?: Date;
  qty: Decimal;
  /** Total functional cost of the whole quantity. */
  costFunctional: Decimal;
  sourcePostingRef: string;
}): Lot {
  if (!input.qty.greaterThan(0)) throw new InvalidQuantityError(input.qty);
  return {
    id: input.id,
    accountId: input.accountId,
    currency: input.currency,
    acquiredAt: input.acquiredAt,
    heldSince: input.heldSince ?? input.acquiredAt,
    qtyInitial: input.qty,
    qtyRemaining: input.qty,
    unitCostFunctional: roundHalfEven(input.costFunctional.dividedBy(input.qty), UNIT_COST_SCALE),
    costRemainingFunctional: input.costFunctional,
    sourcePostingRef: input.sourcePostingRef,
    voided: false,
  };
}

/**
 * R20: consumes the oldest lots of one account first, only among lots the account already held at `at`. A full consumption takes
 * exactly the lot's remaining cost.
 */
export function consumeFifo(
  lots: readonly Lot[],
  accountId: string,
  currency: string,
  qty: Decimal,
  functional: Currency,
  at: Date,
): { consumptions: LotTake[]; totalCost: Decimal; lots: Lot[] } {
  if (!qty.greaterThan(0)) throw new InvalidQuantityError(qty);

  const usable = lots
    .filter((l) => l.accountId === accountId && l.currency === currency && !l.voided && l.qtyRemaining.greaterThan(0) && l.heldSince.getTime() <= at.getTime())
    .sort((a, b) => a.acquiredAt.getTime() - b.acquiredAt.getTime() || a.id.localeCompare(b.id));
  const available = usable.reduce((sum, l) => sum.plus(l.qtyRemaining), qty.minus(qty));
  if (available.lessThan(qty)) throw new InsufficientLotsError(accountId, currency, qty, available);

  const updated = new Map<string, Lot>();
  const consumptions: LotTake[] = [];
  let needed = qty;
  let totalCost = qty.minus(qty);
  for (const lot of usable) {
    if (needed.isZero()) break;
    const take = needed.lessThan(lot.qtyRemaining) ? needed : lot.qtyRemaining;
    const full = take.equals(lot.qtyRemaining);
    const cost = full
      ? lot.costRemainingFunctional
      : roundHalfEven(take.times(lot.costRemainingFunctional).dividedBy(lot.qtyRemaining), functional.scale);
    consumptions.push({ lotId: lot.id, qty: take, costFunctional: cost });
    updated.set(lot.id, {
      ...lot,
      qtyRemaining: lot.qtyRemaining.minus(take),
      costRemainingFunctional: lot.costRemainingFunctional.minus(cost),
    });
    totalCost = totalCost.plus(cost);
    needed = needed.minus(take);
  }
  return { consumptions, totalCost, lots: lots.map((l) => updated.get(l.id) ?? l) };
}

/**
 * R20: moves `qty` between own accounts without realizing anything. Consumes the source account's lots FIFO and
 * creates, per consumed lot, a destination lot with the same `acquiredAt` and the exact cost moved. The
 * destination holds it only since `at`: it cannot be spent before the units arrived.
 */
export function transferLots(
  lots: readonly Lot[],
  p: {
    fromAccountId: string;
    toAccountId: string;
    currency: string;
    qty: Decimal;
    functional: Currency;
    at: Date;
    newId: () => string;
    sourcePostingRef: string;
  },
): { consumptions: LotTake[]; created: Lot[]; totalCost: Decimal; lots: Lot[] } {
  const fifo = consumeFifo(lots, p.fromAccountId, p.currency, p.qty, p.functional, p.at);
  const byId = new Map(lots.map((l) => [l.id, l]));
  const created = fifo.consumptions.map((c) =>
    newLot({
      id: p.newId(),
      accountId: p.toAccountId,
      currency: p.currency,
      acquiredAt: (byId.get(c.lotId) as Lot).acquiredAt,
      heldSince: p.at,
      qty: c.qty,
      costFunctional: c.costFunctional,
      sourcePostingRef: p.sourcePostingRef,
    }),
  );
  return { consumptions: fifo.consumptions, created, totalCost: fifo.totalCost, lots: [...fifo.lots, ...created] };
}

export function peekFifoCost(lots: readonly Lot[], accountId: string, currency: string, qty: Decimal, functional: Currency, at: Date): Decimal {
  return consumeFifo(lots, accountId, currency, qty, functional, at).totalCost;
}

export function restoreConsumptions(lots: readonly Lot[], consumptions: readonly LotTake[]): Lot[] {
  const byId = new Map(lots.map((l) => [l.id, l]));
  for (const c of consumptions) {
    const lot = byId.get(c.lotId);
    if (!lot) throw new LotNotFoundError(c.lotId);
    byId.set(c.lotId, {
      ...lot,
      qtyRemaining: lot.qtyRemaining.plus(c.qty),
      costRemainingFunctional: lot.costRemainingFunctional.plus(c.costFunctional),
    });
  }
  return lots.map((l) => byId.get(l.id) ?? l);
}
