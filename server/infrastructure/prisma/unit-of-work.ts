import { randomUUID } from "node:crypto";
import { ForbiddenError, NotAMemberError } from "@/server/application/errors";
import type { Actor, Clock, Ids, LedgerScope, LedgerSummary, LedgerTx, RunOptions, UnitOfWork } from "@/server/application/ports";
import type { Db } from "@/server/db/client";
import { isRetryable, mapStoreError } from "@/server/infrastructure/prisma/errors";
import { createLedgerTx } from "@/server/infrastructure/prisma/store";
import type { DbTx, LedgerTxFactory } from "@/server/infrastructure/prisma/types";

export interface UnitOfWorkOptions {
  /** Role to `SET LOCAL ROLE` to in every transaction (the application role in production-like runs and tests). */
  assumeRole?: string;
  clock?: Clock;
  ids?: Ids;
  /** Builds the repositories over a transaction. Defaults to the Prisma store; tests may substitute one. */
  createTx?: LedgerTxFactory;
  /** Pause before a retry, multiplied by the attempt number. */
  retryDelayMs?: number;
}

const MAX_RETRIES = 3;
const ROLE_NAME = /^[a-z_][a-z0-9_]*$/;

const text = { v: "pg/text@1" } as const;

/** Thrown inside a dry run's transaction to make it roll back; it never leaves `run`. */
class DryRunRollback extends Error {}

/**
 * The Prisma `UnitOfWork`: one database transaction per run, scoped to a ledger and an actor.
 *
 * 1. `REPEATABLE READ, READ ONLY` first, when asked (the integrity check).
 * 2. Assume the application role, so row level security applies, and set `app.user_id` / `app.ledger_id`.
 * 3. Check membership (not for `create`), refuse a VIEWER in write mode. `member` mode only checks membership.
 * 4. Write mode locks the ledger row with `FOR NO KEY UPDATE` (R16): runs on one ledger are serialized.
 *    `create` takes an advisory lock on the id instead, since there is no row yet.
 * Deadlocks and serialization failures (40P01, 40001) re-run the whole unit, up to three times.
 * A dry run fires the deferred triggers at the end (they would otherwise wait for a COMMIT that never comes) and rolls back.
 */
export function createUnitOfWork(db: Db, opts: UnitOfWorkOptions = {}): UnitOfWork {
  const clock: Clock = opts.clock ?? { now: () => new Date() };
  const ids: Ids = opts.ids ?? { newId: () => randomUUID() };
  const build = opts.createTx ?? createLedgerTx;
  const delay = opts.retryDelayMs ?? 10;
  if (opts.assumeRole !== undefined && !ROLE_NAME.test(opts.assumeRole)) throw new Error(`invalid role name ${opts.assumeRole}`);

  async function dryRun<T>(scope: LedgerScope, fn: (tx: LedgerTx) => Promise<T>, readOnlySnapshot: boolean): Promise<T> {
    let done: { result: T } | undefined;
    try {
      await transact(scope, fn, readOnlySnapshot, async (tx, result) => {
        await tx.execute(tx.raw.sql`SET CONSTRAINTS ALL IMMEDIATE`.affectedCount().build());
        done = { result };
        throw new DryRunRollback("dry run");
      });
    } catch (error) {
      if (!(error instanceof DryRunRollback)) throw error;
    }
    if (!done) throw new Error("a dry run ended without a result");
    return done.result;
  }

  async function transact<T>(
    scope: LedgerScope,
    fn: (tx: LedgerTx) => Promise<T>,
    readOnlySnapshot: boolean,
    beforeCommit?: (tx: DbTx, result: T) => Promise<void>,
  ): Promise<T> {
    return db.transaction(async (tx) => {
      const { ledgerId, actor, mode } = scope;
      if (readOnlySnapshot) await tx.execute(tx.raw.sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`.affectedCount().build());
      if (opts.assumeRole) await tx.query(tx.raw.sql`SELECT set_config('role', ${opts.assumeRole}, true) AS v`.returnsRow(text).build());
      await tx.query(tx.raw.sql`SELECT set_config('app.user_id', ${actor.userId}, true) AS v`.returnsRow(text).build());
      await tx.query(tx.raw.sql`SELECT set_config('app.ledger_id', ${ledgerId}, true) AS v`.returnsRow(text).build());

      if (mode === "create") {
        await tx.query(tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${ledgerId}))::text AS v`.returnsRow(text).build());
      } else {
        const member = await tx.orm.public.LedgerMember.where({ ledgerId, userId: actor.userId }).first();
        if (!member) throw new NotAMemberError(actor.userId, ledgerId);
        if (mode === "write") {
          if (member.role === "VIEWER") throw new ForbiddenError("viewers cannot write to a ledger");
          await tx.orm.public.Ledger.where({ id: ledgerId }).forNoKeyUpdate().first();
        }
      }
      const result = await fn(build(tx, { ledgerId, actor, clock, ids }));
      await beforeCommit?.(tx, result);
      return result;
    });
  }

  async function discover(actor: Actor): Promise<LedgerSummary[]> {
    return db.transaction(async (tx) => {
      if (opts.assumeRole) await tx.query(tx.raw.sql`SELECT set_config('role', ${opts.assumeRole}, true) AS v`.returnsRow(text).build());
      await tx.query(tx.raw.sql`SELECT set_config('app.user_id', ${actor.userId}, true) AS v`.returnsRow(text).build());
      const rows = await tx.query(
        tx.raw.sql`
          SELECT l.id::text AS id, l.name AS name, c.code AS fc, l.timezone AS tz, l.status::text AS status, m.role::text AS role,
                 coalesce(to_char(l."lockedThrough", 'YYYY-MM-DD'), '') AS locked
          FROM ledger l
          JOIN ledger_member m ON m."ledgerId" = l.id AND m."userId" = ${actor.userId}
          JOIN currency c ON c.id = l."functionalCurrencyId"
          ORDER BY l.name, l.id`
          .returnsRow({ id: "pg/text@1", name: "pg/text@1", fc: "pg/text@1", tz: "pg/text@1", status: "pg/text@1", role: "pg/text@1", locked: "pg/text@1" })
          .build(),
      );
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        functionalCurrency: r.fc,
        timezone: r.tz,
        status: r.status as LedgerSummary["status"],
        role: r.role as LedgerSummary["role"],
        ...(r.locked !== "" && { lockedThrough: r.locked }),
      }));
    });
  }

  return {
    async listLedgers(actor) {
      for (let attempt = 0; ; attempt++) {
        try {
          return await discover(actor);
        } catch (error) {
          if (isRetryable(error) && attempt < MAX_RETRIES) continue;
          throw mapStoreError(error);
        }
      }
    },

    async run<T>(scope: LedgerScope, fn: (tx: LedgerTx) => Promise<T>, runOpts?: RunOptions): Promise<T> {
      const readOnlySnapshot = runOpts?.isolation === "REPEATABLE_READ_READ_ONLY";
      for (let attempt = 0; ; attempt++) {
        try {
          return await (runOpts?.dryRun ? dryRun : transact)(scope, fn, readOnlySnapshot);
        } catch (error) {
          if (isRetryable(error) && attempt < MAX_RETRIES) {
            if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay * (attempt + 1)));
            continue;
          }
          throw mapStoreError(error);
        }
      }
    },
  };
}
