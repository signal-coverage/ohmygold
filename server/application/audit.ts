import { chainHash, GENESIS_HASH, type AuditRow } from "@/server/domain";
import type { AuditAppend, AuditRecord } from "@/server/application/ports";

/** What the hash covers. Shared by every store so the chain verifies whichever one wrote it. */
export function auditPayload(ledgerId: string, row: Omit<AuditRecord, "prevHash" | "hash">) {
  return {
    ledgerId,
    seq: row.seq,
    actorId: row.actorId,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    at: row.at.toISOString(),
    before: row.before,
    after: row.after,
  };
}

/** Stores keep JSON, so normalize the same way before hashing: undefined becomes null, Dates and Decimals become text. */
export function toJson(value: unknown): unknown {
  return value === undefined ? null : JSON.parse(JSON.stringify(value));
}

export function nextAuditRecord(ledgerId: string, head: AuditRecord | null, append: AuditAppend, at: Date): AuditRecord {
  const row = {
    seq: (head?.seq ?? 0) + 1,
    actorId: append.actorId,
    action: append.action,
    entityType: append.entityType,
    entityId: append.entityId,
    at,
    before: toJson(append.before),
    after: toJson(append.after),
  };
  const prevHash = head?.hash ?? GENESIS_HASH;
  return { ...row, prevHash, hash: chainHash(prevHash, auditPayload(ledgerId, row)) };
}

/** Rows in the shape `verifyChain` and the integrity check expect. */
export function toChainRows(ledgerId: string, records: readonly AuditRecord[]): AuditRow[] {
  return records.map((r) => ({ seq: r.seq, prevHash: r.prevHash, hash: r.hash, payload: auditPayload(ledgerId, r) }));
}
