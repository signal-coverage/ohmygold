import type { Actor, Clock, Ids, LedgerTx } from "@/server/application/ports";
import type { Db } from "@/server/db/client";

/** The `tx` Prisma hands to a `db.transaction` callback. */
export type DbTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** What a repository needs besides the transaction. */
export interface StoreEnv {
  ledgerId: string;
  actor: Actor;
  clock: Clock;
  ids: Ids;
}

export type LedgerTxFactory = (tx: DbTx, env: StoreEnv) => LedgerTx;
