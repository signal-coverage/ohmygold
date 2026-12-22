import { StoreInvariantError } from "@/server/application/errors";
import type { LedgerTx } from "@/server/application/ports";
import { createAccounts } from "@/server/infrastructure/prisma/store/accounts";
import { createCurrencies } from "@/server/infrastructure/prisma/store/currencies";
import { createLedgers } from "@/server/infrastructure/prisma/store/ledgers";
import { createMembers } from "@/server/infrastructure/prisma/store/members";
import { createRates } from "@/server/infrastructure/prisma/store/rates";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

/** A repository group that a later task implements: any call says so, loudly. */
function pending<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get: (_target, method) => () => {
      throw new StoreInvariantError(`${name}.${String(method)} is not implemented yet`);
    },
  });
}

/** Composes the repositories over one transaction. */
export function createLedgerTx(tx: DbTx, env: StoreEnv): LedgerTx {
  const currencies = createCurrencies(tx);
  return {
    ledgers: createLedgers(tx, env, currencies),
    members: createMembers(tx, env),
    currencies: currencies.repo,
    accounts: createAccounts(tx, env, currencies),
    rates: createRates(tx, env, currencies),
    operations: pending<LedgerTx["operations"]>("operations"),
    entries: pending<LedgerTx["entries"]>("entries"),
    lots: pending<LedgerTx["lots"]>("lots"),
    audit: pending<LedgerTx["audit"]>("audit"),
    assertions: pending<LedgerTx["assertions"]>("assertions"),
  };
}
