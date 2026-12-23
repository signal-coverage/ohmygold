import type { LedgerTx, OperationRecord } from "@/server/application/ports";
import { toDbDecimal } from "@/server/infrastructure/prisma/mappers";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

interface OperationRow {
  id: string;
  type: string;
  effectiveAt: Date;
  effectiveDate: string;
  recordedAt: Date;
  description: string;
  externalRef: string | null;
  evidenceRef: string | null;
  payload: unknown;
  ruleVersion: number;
  idempotencyKey: string;
  reversesOperationId: string | null;
  supersedesOperationId: string | null;
  originalRecordedAt: Date | null;
  originalCreatedBy: string | null;
  createdBy: string;
}

const toRecord = (row: OperationRow): OperationRecord => ({
  id: row.id,
  type: row.type,
  effectiveAt: row.effectiveAt,
  effectiveDate: row.effectiveDate,
  recordedAt: row.recordedAt,
  description: row.description,
  payload: row.payload,
  ruleVersion: row.ruleVersion,
  idempotencyKey: row.idempotencyKey,
  createdBy: row.createdBy,
  ...(row.externalRef !== null && { externalRef: row.externalRef }),
  ...(row.evidenceRef !== null && { evidenceRef: row.evidenceRef }),
  ...(row.reversesOperationId !== null && { reversesOperationId: row.reversesOperationId }),
  ...(row.supersedesOperationId !== null && { supersedesOperationId: row.supersedesOperationId }),
  ...(row.originalRecordedAt !== null && { originalRecordedAt: row.originalRecordedAt }),
  ...(row.originalCreatedBy !== null && { originalCreatedBy: row.originalCreatedBy }),
});

export function createOperations(tx: DbTx, env: StoreEnv): LedgerTx["operations"] {
  const { ledgerId, actor } = env;
  const get = async (id: string): Promise<OperationRecord | null> => {
    const row = await tx.orm.public.Operation.where({ ledgerId, id }).first();
    return row ? toRecord(row as OperationRow) : null;
  };

  return {
    get,

    async byIdempotencyKey(key) {
      const row = await tx.orm.public.Operation.where({ ledgerId, idempotencyKey: key }).first();
      return row ? toRecord(row as OperationRow) : null;
    },

    async insert(o) {
      // recordedAt and createdAt are the database clock: a trigger stamps them (R17), so the app clock cannot backdate a record.
      await tx.orm.public.Operation.create({
        id: o.id,
        ledgerId,
        type: o.type,
        effectiveAt: o.effectiveAt,
        effectiveDate: o.effectiveDate,
        description: o.description,
        payload: o.payload as never,
        ruleVersion: o.ruleVersion,
        idempotencyKey: o.idempotencyKey,
        createdBy: actor.userId,
        ...(o.externalRef !== undefined && { externalRef: o.externalRef }),
        ...(o.evidenceRef !== undefined && { evidenceRef: o.evidenceRef }),
        ...(o.reversesOperationId !== undefined && { reversesOperationId: o.reversesOperationId }),
        ...(o.supersedesOperationId !== undefined && { supersedesOperationId: o.supersedesOperationId }),
        ...(o.originalRecordedAt !== undefined && { originalRecordedAt: o.originalRecordedAt }),
        ...(o.originalCreatedBy !== undefined && { originalCreatedBy: o.originalCreatedBy }),
      });
    },

    async all() {
      const rows = await tx.orm.public.Operation.where({ ledgerId }).orderBy((o) => o.recordedAt.asc()).all();
      return rows
        .map((row) => toRecord(row as OperationRow))
        .sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    },

    async reversalOf(operationId) {
      const row = await tx.orm.public.Operation.where({ ledgerId, reversesOperationId: operationId }).first();
      return row ? toRecord(row as OperationRow) : null;
    },

    async findDuplicates(q) {
      const ids = await tx.query(
        tx.raw.sql`
          SELECT o.id::text AS v
          FROM operation o
          WHERE o."ledgerId" = ${ledgerId}
            AND o.type <> 'REVERSAL'
            AND o."effectiveDate" = ${q.effectiveDate}::date
            AND lower(btrim(o.description)) = lower(btrim(${q.description}::text))
            AND EXISTS (
              SELECT 1
              FROM journal_entry e
              JOIN posting p ON p."entryId" = e.id AND p."ledgerId" = e."ledgerId"
              WHERE e."operationId" = o.id AND e."ledgerId" = o."ledgerId"
                AND p."accountId" = ${q.accountId} AND p.amount = ${toDbDecimal(q.amount)}::numeric
            )
          ORDER BY o."recordedAt", o.id`
          .returnsRow({ v: "pg/text@1" })
          .build(),
      );
      const found: OperationRecord[] = [];
      for (const { v } of ids) {
        const record = await get(v);
        if (record) found.push(record);
      }
      return found;
    },
  };
}
