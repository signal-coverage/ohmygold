import { createHash } from "node:crypto";
import { Decimal } from "@/server/domain/money/decimal";

export const GENESIS_HASH = "0".repeat(64);

export interface AuditRow {
  seq: number;
  prevHash: string;
  hash: string;
  payload: unknown;
}

/**
 * Deterministic JSON (RFC 8785 style): keys sorted by UTF-16 code unit, no whitespace, decimals and bigint as
 * strings, dates as UTC ISO-8601, undefined object members omitted. Non-finite numbers are rejected.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (Decimal.isDecimal(value)) return JSON.stringify(value.toString());
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  switch (typeof value) {
    case "string":
    case "boolean":
      return JSON.stringify(value);
    case "bigint":
      return JSON.stringify(value.toString());
    case "number":
      if (!Number.isFinite(value)) throw new TypeError("canonicalJson cannot represent a non-finite number");
      return JSON.stringify(value);
    case "object": {
      if (Array.isArray(value)) return `[${value.map((item) => (item === undefined ? "null" : canonicalJson(item))).join(",")}]`;
      const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
    }
    default:
      throw new TypeError(`canonicalJson cannot represent a value of type ${typeof value}`);
  }
}

export function chainHash(prevHash: string, payload: unknown): string {
  return createHash("sha256")
    .update(prevHash + canonicalJson(payload))
    .digest("hex");
}

/** Walks the rows in order; `seq` must run 1..n and every row must chain to the previous one. */
export function verifyChain(rows: readonly AuditRow[]): { ok: true } | { ok: false; brokenAtSeq: number } {
  let prev = GENESIS_HASH;
  for (const [index, row] of rows.entries()) {
    const intact = row.seq === index + 1 && row.prevHash === prev && row.hash === chainHash(prev, row.payload);
    if (!intact) return { ok: false, brokenAtSeq: row.seq };
    prev = row.hash;
  }
  return { ok: true };
}
