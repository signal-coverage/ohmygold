import type pg from "pg";
import { newId, type MigratedDatabase } from "./database";

export interface World {
  ledgerId: string;
  currencyId: string;
  accountA: string;
  accountB: string;
}

export interface OperationOptions {
  idempotencyKey?: string;
  externalRef?: string | null;
  reversesOperationId?: string | null;
  /** Local date matching `effectiveAt` in the ledger timezone (UTC for test worlds). */
  effectiveAt?: string;
  effectiveDate?: string;
}

export const POSTING_SQL = `INSERT INTO posting (id, "ledgerId", "entryId", "accountId", "currencyId", amount, "functionalAmount", rate, "rateSource", "rateEffectiveAt", "rateOrigin", "createdBy", position)
  VALUES ($1, $2, $3, $4, $5, $6, $6, 1, 'identity', '2026-03-01T12:00:00Z', 'DERIVED', 'test', (SELECT count(*) FROM posting p0 WHERE p0."entryId" = $3))`;

/**
 * Row builders for schema tests. Worlds use a ledger whose functional currency has 18 decimals, in UTC, so that
 * every builder keeps producing rows that satisfy the entry-integrity triggers (rate 1, balanced pairs).
 */
export function worldBuilders(db: MigratedDatabase) {
  async function newWorld(): Promise<World> {
    const currencyId = newId();
    await db.query(`INSERT INTO currency (id, code, name, kind, scale, "createdBy") VALUES ($1, $2, 'Test', 'CRYPTO', 18, 'test')`, [
      currencyId,
      `T${currencyId.slice(0, 7)}`,
    ]);
    const ledgerId = newId();
    await db.query(`INSERT INTO ledger (id, name, "functionalCurrencyId", timezone, "createdBy") VALUES ($1, 'Test', $2, 'UTC', 'test')`, [ledgerId, currencyId]);
    const account = async (name: string) => {
      const id = newId();
      await db.query(
        `INSERT INTO account (id, "ledgerId", kind, name, "currencyId", subtype, "openedAt", "createdBy") VALUES ($1, $2, 'ASSET', $3, $4, 'WALLET', '2026-01-01', 'test')`,
        [id, ledgerId, name, currencyId],
      );
      return id;
    };
    return { ledgerId, currencyId, accountA: await account("A"), accountB: await account("B") };
  }

  async function insertOperation(ledgerId: string, opts: OperationOptions = {}): Promise<string> {
    const id = newId();
    await db.query(
      `INSERT INTO operation (id, "ledgerId", type, "effectiveAt", "effectiveDate", description, "externalRef", payload, "ruleVersion", "idempotencyKey", "reversesOperationId", "createdBy")
       VALUES ($1, $2, 'EXPENSE', $3, $4, 'test', $5, '{}'::jsonb, 1, $6, $7, 'test')`,
      [
        id,
        ledgerId,
        opts.effectiveAt ?? "2026-03-01T12:00:00Z",
        opts.effectiveDate ?? "2026-03-01",
        opts.externalRef ?? null,
        opts.idempotencyKey ?? `key-${id}`,
        opts.reversesOperationId ?? null,
      ],
    );
    return id;
  }

  /** The write-side protocol: the ledger counter moves first and the entry takes the new value as its seq. */
  async function bumpSeq(ledgerId: string): Promise<number> {
    const rows = (await db.query(`UPDATE ledger SET "lastSeq" = "lastSeq" + 1 WHERE id = $1 RETURNING "lastSeq"::int AS seq`, [ledgerId])).rows;
    return rows[0].seq as number;
  }

  /** Inserts an entry with the next seq, or with an explicit `seq` (which does not move the ledger counter). */
  async function insertEntry(ledgerId: string, operationId: string, explicitSeq?: number): Promise<string> {
    const seq = explicitSeq ?? (await bumpSeq(ledgerId));
    const id = newId();
    await db.query(
      `INSERT INTO journal_entry (id, "ledgerId", "operationId", "effectiveAt", kind, seq, "createdBy") VALUES ($1, $2, $3, '2026-03-01T12:00:00Z', 'POSTING', $4, 'test')`,
      [id, ledgerId, operationId, seq],
    );
    return id;
  }

  async function insertPosting(
    w: World,
    entryId: string,
    accountId: string,
    amount: string,
    opts: { ledgerId?: string; currencyId?: string } = {},
  ): Promise<string> {
    const id = newId();
    await db.query(POSTING_SQL, [id, opts.ledgerId ?? w.ledgerId, entryId, accountId, opts.currencyId ?? w.currencyId, amount]);
    return id;
  }

  /**
   * Creates an operation, a journal entry and `body`'s postings in ONE transaction, the only way postings can be
   * added (the entry is sealed when its transaction ends). Commits on success and rolls back if `body` throws.
   */
  async function inNewEntry<T>(
    w: Pick<World, "ledgerId">,
    body: (client: pg.Client, entryId: string) => Promise<T>,
    entry: { kind?: "POSTING" | "REVERSAL"; reversesEntryId?: string | null } = {},
  ): Promise<T> {
    return db.withClient(async (c) => {
      await c.query("BEGIN");
      try {
        const operationId = newId();
        await c.query(
          `INSERT INTO operation (id, "ledgerId", type, "effectiveAt", "effectiveDate", description, payload, "ruleVersion", "idempotencyKey", "createdBy")
           VALUES ($1, $2, 'EXPENSE', '2026-03-01T12:00:00Z', '2026-03-01', 'test', '{}'::jsonb, 1, $3, 'test')`,
          [operationId, w.ledgerId, `key-${operationId}`],
        );
        const entryId = newId();
        const seq = (await c.query(`UPDATE ledger SET "lastSeq" = "lastSeq" + 1 WHERE id = $1 RETURNING "lastSeq"::int AS seq`, [w.ledgerId])).rows[0].seq as number;
        await c.query(
          `INSERT INTO journal_entry (id, "ledgerId", "operationId", "effectiveAt", kind, seq, "reversesEntryId", "createdBy") VALUES ($1, $2, $3, '2026-03-01T12:00:00Z', $5, $4, $6, 'test')`,
          [entryId, w.ledgerId, operationId, seq, entry.kind ?? "POSTING", entry.reversesEntryId ?? null],
        );
        const result = await body(c, entryId);
        await c.query("COMMIT");
        return result;
      } catch (error) {
        await c.query("ROLLBACK").catch(() => undefined);
        throw error;
      }
    });
  }

  /** A committed, balanced entry: +amount on account A and -amount on account B (rate 1). */
  async function insertPostedEntry(
    w: World,
    amount = "1",
    entry: { kind?: "POSTING" | "REVERSAL"; reversesEntryId?: string | null } = {},
  ): Promise<{ entryId: string; postingIds: [string, string] }> {
    const postingIds: [string, string] = [newId(), newId()];
    const entryId = await inNewEntry(w, async (c, id) => {
      await c.query(POSTING_SQL, [postingIds[0], w.ledgerId, id, w.accountA, w.currencyId, amount]);
      await c.query(POSTING_SQL, [postingIds[1], w.ledgerId, id, w.accountB, w.currencyId, `-${amount}`]);
      return id;
    }, entry);
    return { entryId, postingIds };
  }

  async function insertLot(w: World, postingId: string, accountId: string, ledgerId = w.ledgerId): Promise<string> {
    const id = newId();
    await db.query(
      `INSERT INTO lot (id, "ledgerId", "accountId", "currencyId", "acquiredAt", "heldSince", "qtyInitial", "qtyRemaining", "unitCostFunctional", "costRemainingFunctional", "sourcePostingId", "createdBy")
       VALUES ($1, $2, $3, $4, '2026-03-01T12:00:00Z', '2026-03-01T12:00:00Z', 1, 1, 1, 1, $5, 'test')`,
      [id, ledgerId, accountId, w.currencyId, postingId],
    );
    return id;
  }

  return { newWorld, insertOperation, bumpSeq, insertEntry, insertPosting, inNewEntry, insertPostedEntry, insertLot };
}
