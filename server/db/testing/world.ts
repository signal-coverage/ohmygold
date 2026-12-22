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

export const POSTING_SQL = `INSERT INTO posting (id, "ledgerId", "entryId", "accountId", "currencyId", amount, "functionalAmount", rate, "rateSource", "rateEffectiveAt", "rateOrigin", "createdBy")
  VALUES ($1, $2, $3, $4, $5, $6, $6, 1, 'identity', '2026-03-01T12:00:00Z', 'DERIVED', 'test')`;

let seqCounter = 0;
const nextSeq = () => ++seqCounter;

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

  async function insertEntry(ledgerId: string, operationId: string, seq: number = nextSeq()): Promise<string> {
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

  /** Inserts a balanced pair of postings (+amount on A, -amount on B) in a single transaction; returns both ids. */
  async function insertBalancedPair(w: World, entryId: string, amount = "1"): Promise<[string, string]> {
    const ids: [string, string] = [newId(), newId()];
    await db.withClient(async (c) => {
      await c.query("BEGIN");
      await c.query(POSTING_SQL, [ids[0], w.ledgerId, entryId, w.accountA, w.currencyId, amount]);
      await c.query(POSTING_SQL, [ids[1], w.ledgerId, entryId, w.accountB, w.currencyId, `-${amount}`]);
      await c.query("COMMIT");
    });
    return ids;
  }

  async function insertLot(w: World, postingId: string, accountId: string, ledgerId = w.ledgerId): Promise<string> {
    const id = newId();
    await db.query(
      `INSERT INTO lot (id, "ledgerId", "accountId", "currencyId", "acquiredAt", "qtyInitial", "qtyRemaining", "unitCostFunctional", "costRemainingFunctional", "sourcePostingId", "createdBy")
       VALUES ($1, $2, $3, $4, '2026-03-01T12:00:00Z', 1, 1, 1, 1, $5, 'test')`,
      [id, ledgerId, accountId, w.currencyId, postingId],
    );
    return id;
  }

  return { newWorld, insertOperation, insertEntry, insertPosting, insertBalancedPair, insertLot };
}
