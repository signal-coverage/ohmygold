import type { RouterOutputs } from "@/lib/trpc/client";
import { BANK_ARS, FOOD, uuid, type TestAccount } from "./accounts";

export type TestEntry = RouterOutputs["operation"]["journal"]["items"][number];

export function posting(account: TestAccount, amount: string, over: Partial<TestEntry["postings"][number]> = {}): TestEntry["postings"][number] {
  return { accountId: account.id, accountName: account.name, currency: account.currency ?? "ARS", amount, functionalAmount: amount, rate: "1", rateSource: "IDENTITY", rateOrigin: "TABLE", ...over };
}

export const HEALTH_CATEGORY: NonNullable<TestEntry["category"]> = { id: uuid(3001), name: "Pharmacy", icon: "health", colour: "sky" };

/** An expense of 100 ARS, unless told otherwise. */
export function entry(seq: number, over: Partial<TestEntry> = {}): TestEntry {
  return {
    operationId: uuid(1000 + seq),
    entryId: uuid(2000 + seq),
    seq,
    effectiveAt: "2026-12-01T13:00:00.000Z",
    recordedAt: "2026-12-01T13:00:05.000Z",
    type: "EXPENSE",
    description: `Lunch ${seq}`,
    kind: "POSTING",
    postings: [posting(FOOD, "100"), posting(BANK_ARS, "-100")],
    ...over,
  };
}

export function reversalOf(original: TestEntry, seq: number, over: Partial<TestEntry> = {}): TestEntry {
  return entry(seq, {
    type: "REVERSAL",
    kind: "REVERSAL",
    description: "Wrong amount",
    effectiveAt: "2026-12-02T13:00:00.000Z",
    reversesOperationId: original.operationId,
    postings: original.postings.map((p) => ({ ...p, amount: p.amount.startsWith("-") ? p.amount.slice(1) : `-${p.amount}` })),
    ...over,
  });
}
