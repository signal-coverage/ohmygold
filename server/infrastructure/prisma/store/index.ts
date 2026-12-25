import type { LedgerTx } from "@/server/application/ports";
import { createAccounts } from "@/server/infrastructure/prisma/store/accounts";
import { createAssertions } from "@/server/infrastructure/prisma/store/assertions";
import { createAudit } from "@/server/infrastructure/prisma/store/audit";
import { createCategories } from "@/server/infrastructure/prisma/store/categories";
import { createCurrencies } from "@/server/infrastructure/prisma/store/currencies";
import { createEntries } from "@/server/infrastructure/prisma/store/entries";
import { createImports } from "@/server/infrastructure/prisma/store/imports";
import { createLedgers } from "@/server/infrastructure/prisma/store/ledgers";
import { createLots } from "@/server/infrastructure/prisma/store/lots";
import { createMembers } from "@/server/infrastructure/prisma/store/members";
import { createOperations } from "@/server/infrastructure/prisma/store/operations";
import { createRates } from "@/server/infrastructure/prisma/store/rates";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

/** Composes the repositories over one transaction. */
export function createLedgerTx(tx: DbTx, env: StoreEnv): LedgerTx {
  const currencies = createCurrencies(tx);
  return {
    ledgers: createLedgers(tx, env, currencies),
    members: createMembers(tx, env, currencies),
    currencies: currencies.repo,
    accounts: createAccounts(tx, env, currencies),
    rates: createRates(tx, env, currencies),
    operations: createOperations(tx, env),
    entries: createEntries(tx, env, currencies),
    lots: createLots(tx, env, currencies),
    audit: createAudit(tx, env),
    assertions: createAssertions(tx, env),
    imports: createImports(tx, env),
    categories: createCategories(tx, env),
  };
}
