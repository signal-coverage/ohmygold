import type { LedgerTx } from "@/server/application/ports";
import type { Account, Lot } from "@/server/domain";

/** A lot and the entries that moved its units. */
interface TrackedLot {
  lot: Lot;
  createdBy: string;
  drawnBy: string[];
}

/**
 * The store as an import sees it: a ledger that starts empty and that nobody else writes to. Every write goes to the real
 * store. Reads that each operation repeats over the whole ledger (accounts, currencies, lots and their last activity) are
 * answered from what was written, because reading them back makes a long file quadratic. The rate table answers nothing:
 * the file states the rates its operations use. Likely duplicates are not looked for: nobody reads those warnings.
 */
export function replayStore(tx: LedgerTx): LedgerTx {
  const lots = new Map<string, TrackedLot>();
  const entryOfPosting = new Map<string, string>();
  const effectiveAt = new Map<string, Date>();
  const reversedAt = new Map<string, Date>();
  const entryOf = (postingId: string): string => entryOfPosting.get(postingId) ?? postingId;
  let accounts: Promise<Account[]> | undefined;
  let systemKeys: Promise<ReadonlyMap<string, string>> | undefined;
  let currencies: ReturnType<LedgerTx["currencies"]["all"]> | undefined;

  return {
    ...tx,
    currencies: { ...tx.currencies, all: () => (currencies ??= tx.currencies.all()) },
    accounts: {
      ...tx.accounts,
      all: () => (accounts ??= tx.accounts.all()),
      systemKeys: () => (systemKeys ??= tx.accounts.systemKeys()),
      create: async (account) => {
        const created = await tx.accounts.create(account);
        accounts = systemKeys = undefined;
        return created;
      },
      update: async (id, patch) => {
        await tx.accounts.update(id, patch);
        accounts = undefined;
      },
    },
    rates: { ...tx.rates, candidates: async () => [] },
    operations: { ...tx.operations, findDuplicates: async () => [] },
    entries: {
      ...tx.entries,
      insert: async (entry) => {
        await tx.entries.insert(entry);
        effectiveAt.set(entry.id, entry.effectiveAt);
        if (entry.reversesEntryId !== undefined) reversedAt.set(entry.reversesEntryId, entry.effectiveAt);
        for (const posting of entry.postings) entryOfPosting.set(posting.id, entry.id);
      },
    },
    lots: {
      ...tx.lots,
      all: async () => [...lots.values()].map((t) => t.lot),
      insert: async (lot, sourcePostingId) => {
        await tx.lots.insert(lot, sourcePostingId);
        lots.set(lot.id, { lot: { ...lot, sourcePostingRef: sourcePostingId }, createdBy: entryOf(sourcePostingId), drawnBy: [] });
      },
      apply: async (after) => {
        await tx.lots.apply(after);
        for (const lot of after) {
          const tracked = lots.get(lot.id);
          if (tracked) tracked.lot = lot;
        }
      },
      addConsumption: async (consumption) => {
        await tx.lots.addConsumption(consumption);
        lots.get(consumption.lotId)?.drawnBy.push(entryOf(consumption.postingId));
      },
      lastActivity: async (accountId, currency, opts) => {
        let latest: Date | null = null;
        const see = (at: Date | undefined) => {
          if (at && (!latest || at.getTime() > latest.getTime())) latest = at;
        };
        for (const { lot, createdBy, drawnBy } of lots.values()) {
          if (lot.voided || lot.accountId !== accountId || lot.currency !== currency) continue;
          see(effectiveAt.get(createdBy));
          for (const entry of drawnBy) if (entry !== opts?.ignoreReversalOf) see(reversedAt.get(entry) ?? effectiveAt.get(entry));
        }
        return latest;
      },
    },
  };
}
