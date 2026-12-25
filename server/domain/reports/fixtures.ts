import type { Account, AccountKind, PostedEntry } from "@/server/domain/ledger/types";
import { d } from "@/server/domain/money/decimal";
import type { Currency } from "@/server/domain/money/money";
import type { ReportAccount } from "@/server/domain/reports/types";
import { ARS, BTC, USD, USDC } from "@/server/domain/testing/fixtures";

const ETH: Currency = { code: "ETH", kind: "CRYPTO", scale: 18 };
const CURRENCIES: Record<string, Currency> = { ARS, BTC, ETH, USD, USDC };

export function acct(
  id: string,
  kind: AccountKind,
  o: { name?: string; currency?: string; system?: boolean; parentId?: string; subtype?: string; systemKey?: string; status?: Account["status"] } = {},
): ReportAccount {
  return {
    id,
    name: o.name ?? id,
    kind,
    ...(o.currency !== undefined && { currency: o.currency }),
    status: o.status ?? "OPEN",
    isSystem: o.system ?? o.systemKey !== undefined,
    subtype: o.subtype ?? kind,
    ...(o.parentId !== undefined && { parentId: o.parentId }),
    ...(o.systemKey !== undefined && { systemKey: o.systemKey }),
  };
}

/** `lines` are `[accountId, currencyCode, native, functional]`, debit positive. The functional currency of the fixtures is ARS. */
export function entry(o: {
  id: string;
  seq: number;
  at: string;
  op?: string;
  kind?: "POSTING" | "REVERSAL";
  reverses?: string;
  lines: readonly (readonly [string, string, string, string])[];
}): PostedEntry {
  const effectiveAt = new Date(o.at);
  return {
    id: o.id,
    ledgerId: "L1",
    operationId: o.op ?? `op-${o.id}`,
    seq: o.seq,
    effectiveAt,
    kind: o.kind ?? "POSTING",
    ...(o.reverses !== undefined && { reversesEntryId: o.reverses }),
    postings: o.lines.map(([accountId, code, native, functional], i) => ({
      id: `${o.id}-p${i}`,
      accountId,
      currency: CURRENCIES[code] ?? ARS,
      amount: d(native),
      functionalAmount: d(functional),
      rate: { rate: d("1"), source: "MANUAL", effectiveAt, origin: "TABLE" as const },
    })),
  };
}

export { ARS, USD, USDC };
