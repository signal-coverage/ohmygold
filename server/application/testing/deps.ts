import { randomUUID } from "node:crypto";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import type { Clock, UnitOfWork } from "@/server/application/ports";
import { createMemoryStore, type MemoryState } from "@/server/application/testing/memory-store";
import { OWNER, seedLedgerVia } from "@/server/application/testing/fixtures";
import type { Actor } from "@/server/application/ports";

/** A clock the test moves by hand. */
export function manualClock(start: Date): Clock & { set(at: Date): void } {
  let current = start;
  return { now: () => current, wallNow: () => current, set: (at) => (current = at) };
}

export interface TestWorld {
  deps: UseCaseDeps;
  unitOfWork: UnitOfWork;
  state: MemoryState;
  clock: Clock & { set(at: Date): void };
  /** Creates a seeded ledger (the owner is `u1`) through the store, bypassing the use cases. */
  seed(actor?: Actor): Promise<{ ledgerId: string; actor: Actor }>;
}

/** Leaves an operation without a category, as one recorded before the category was required: nothing can post one now. */
export function forgetCategory({ state }: TestWorld, ledgerId: string, operationId: string): void {
  const data = state.ledgers.get(ledgerId)!;
  state.ledgers.set(ledgerId, { ...data, labels: data.labels.filter((l) => l.operationId !== operationId) });
}

/** The use cases wired to the in-memory store with a manual clock (default: 2026-03-10T15:00Z). */
export function testWorld(start = new Date("2026-03-10T15:00:00.000Z")): TestWorld {
  const clock = manualClock(start);
  const { unitOfWork, state } = createMemoryStore({}, { clock });
  return {
    deps: { uow: unitOfWork, clock, ids: { newId: randomUUID } },
    unitOfWork,
    state,
    clock,
    seed: (actor = OWNER) => seedLedgerVia(unitOfWork, actor),
  };
}
