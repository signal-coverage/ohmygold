import { StoreInvariantError } from "@/server/application/errors";
import type { LedgerTx } from "@/server/application/ports";
import type { Currency } from "@/server/domain";
import type { DbTx } from "@/server/infrastructure/prisma/types";

interface CurrencyRow extends Currency {
  id: string;
}

export interface CurrencyCatalog {
  repo: LedgerTx["currencies"];
  byId(): Promise<ReadonlyMap<string, Currency>>;
  idsByCode(): Promise<ReadonlyMap<string, string>>;
}

/** The currencies visible to the transaction (the system catalog and the ledger's own), read once per transaction. */
export function createCurrencies(tx: DbTx): CurrencyCatalog {
  let loaded: Promise<CurrencyRow[]> | undefined;
  const load = (): Promise<CurrencyRow[]> => {
    loaded ??= (async () => (await tx.orm.public.Currency.all()).map((r) => ({ id: r.id, code: r.code, kind: r.kind, scale: r.scale })))();
    return loaded;
  };
  const plain = ({ code, kind, scale }: CurrencyRow): Currency => ({ code, kind, scale });

  return {
    repo: {
      async all() {
        return (await load()).map(plain);
      },
      async idOf(code) {
        const found = (await load()).find((c) => c.code === code);
        if (!found) throw new StoreInvariantError(`unknown currency ${code}`);
        return found.id;
      },
    },
    async byId() {
      return new Map((await load()).map((c) => [c.id, plain(c)]));
    },
    async idsByCode() {
      return new Map((await load()).map((c) => [c.code, c.id]));
    },
  };
}
