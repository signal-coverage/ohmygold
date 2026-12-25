import type { LedgerTx } from "@/server/application/ports";
import type { Account } from "@/server/domain";

/**
 * The store as an import sees it: a ledger that starts empty and that nobody else writes to. Every write goes to the real
 * store. Reads that each operation repeats over the whole ledger (accounts and currencies) are answered from memory,
 * because reading them back makes a long file quadratic. Likely duplicates are not looked for: nobody reads those warnings.
 */
export function replayStore(tx: LedgerTx): LedgerTx {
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
    operations: { ...tx.operations, findDuplicates: async () => [] },
  };
}
