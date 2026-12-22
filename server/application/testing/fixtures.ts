import { randomUUID } from "node:crypto";
import { SYSTEM_ACCOUNT_OPENED_AT, SYSTEM_ACCOUNT_SPECS } from "@/server/application/system-keys";
import type { Actor, LedgerScope, NewEntry, NewOperation, UnitOfWork } from "@/server/application/ports";
import { d, identityRate, type Currency, type DecimalInput } from "@/server/domain";
import { ARS } from "@/server/domain/testing/fixtures";

export const OWNER: Actor = { userId: "u1" };

/** Names of the non-system accounts every seeded ledger has. */
export const SEEDED = {
  cashArs: "Cash ARS",
  bankUsdc: "Bank USDC",
  salary: "Salary",
  food: "Food",
} as const;

export const SEED_TIMEZONE = "America/Argentina/Buenos_Aires";

/**
 * Creates a ledger (ARS functional, owner `u1`) through the store itself, so any `UnitOfWork` can seed with it:
 * the system accounts of `SYSTEM_ACCOUNT_SPECS` plus the accounts named in `SEEDED`.
 */
export async function seedLedgerVia(unitOfWork: UnitOfWork, actor: Actor = OWNER): Promise<{ ledgerId: string; actor: Actor }> {
  const ledgerId = randomUUID();
  const scope: LedgerScope = { ledgerId, actor, mode: "create" };
  await unitOfWork.run(scope, async (tx) => {
    await tx.ledgers.create({ id: ledgerId, name: "Test ledger", functionalCurrency: "ARS", timezone: SEED_TIMEZONE });
    await tx.members.add(actor.userId, "OWNER");
    for (const spec of SYSTEM_ACCOUNT_SPECS) {
      await tx.accounts.create({ id: randomUUID(), kind: spec.kind, name: spec.name, subtype: spec.subtype, systemKey: spec.key, openedAt: SYSTEM_ACCOUNT_OPENED_AT });
    }
    const plain = [
      { kind: "ASSET", name: SEEDED.cashArs, subtype: "CASH", currency: "ARS" },
      { kind: "ASSET", name: SEEDED.bankUsdc, subtype: "BANK", currency: "USDC" },
      { kind: "INCOME", name: SEEDED.salary, subtype: "SALARY" },
      { kind: "EXPENSE", name: SEEDED.food, subtype: "FOOD" },
    ] as const;
    for (const a of plain) await tx.accounts.create({ id: randomUUID(), openedAt: "2026-01-01", ...a });
  });
  return { ledgerId, actor };
}

export function newOperation(over: Partial<NewOperation> = {}): NewOperation {
  return {
    id: randomUUID(),
    type: "EXPENSE",
    effectiveAt: new Date("2026-03-10T12:00:00.000Z"),
    effectiveDate: "2026-03-10",
    description: "test operation",
    payload: { type: "EXPENSE" },
    ruleVersion: 1,
    idempotencyKey: randomUUID(),
    ...over,
  };
}

export interface PostingSpec {
  accountId: string;
  amount: DecimalInput;
  /** Defaults to ARS at rate 1, so `functionalAmount` equals `amount`. */
  currency?: Currency;
  functionalAmount?: DecimalInput;
  rate?: DecimalInput;
}

/** A balanced-by-construction entry: callers pass the postings, this fills ids and rate snapshots. */
export function newEntry(o: {
  operationId: string;
  seq: number;
  postings: readonly PostingSpec[];
  id?: string;
  effectiveAt?: Date;
  kind?: "POSTING" | "REVERSAL";
  reversesEntryId?: string;
}): NewEntry {
  const effectiveAt = o.effectiveAt ?? new Date("2026-03-10T12:00:00.000Z");
  return {
    id: o.id ?? randomUUID(),
    operationId: o.operationId,
    seq: o.seq,
    effectiveAt,
    kind: o.kind ?? "POSTING",
    ...(o.reversesEntryId && { reversesEntryId: o.reversesEntryId }),
    postings: o.postings.map((p) => ({
      id: randomUUID(),
      accountId: p.accountId,
      currency: p.currency ?? ARS,
      amount: d(p.amount),
      functionalAmount: d(p.functionalAmount ?? p.amount),
      rate: p.rate === undefined ? identityRate(effectiveAt) : { rate: d(p.rate), source: "MANUAL", effectiveAt, origin: "TABLE" },
    })),
  };
}
