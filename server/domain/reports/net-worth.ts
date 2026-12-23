import { d } from "@/server/domain/money/decimal";
import type { Currency } from "@/server/domain/money/money";
import type { ExchangeRate, RateOrigin } from "@/server/domain/rates/rates";
import type { AccountKind } from "@/server/domain/ledger/types";
import type { BalanceLine } from "@/server/domain/reports/balances";
import { valueAmount, type ValuationPolicy } from "@/server/domain/reports/valuation";
import type { ReportAccount, UnvaluedLine } from "@/server/domain/reports/types";

export interface NetWorthLine {
  accountId: string;
  name: string;
  kind: AccountKind;
  currency: string;
  /** Native balance, debit positive (a liability is negative). */
  native: string;
  /** Present only when the line could be valued. */
  value?: string;
  rate?: string;
  rateOrigin?: RateOrigin;
  rateId?: string;
}

export interface NetWorthReport {
  asOf: string;
  displayCurrency: string;
  /** What the figures rest on, so no number is shown without its basis (R5). */
  basis: { rateSource: string; maxAgeMs: number; valuation: "closing rate" };
  lines: NetWorthLine[];
  /** Sum of the rounded line values; lines that could not be valued are not in it. */
  total: string;
  complete: boolean;
  unvalued: UnvaluedLine[];
}

export interface NetWorthInput {
  accounts: readonly ReportAccount[];
  balances: readonly BalanceLine[];
  display: Currency;
  rates: readonly ExchangeRate[];
  asOf: Date;
  policy: ValuationPolicy;
}

/** Net worth = non-system ASSET and LIABILITY balances, each valued at the closing rate; each line rounded, total = sum of lines. */
export function netWorth(input: NetWorthInput): NetWorthReport {
  const system = new Set(input.accounts.filter((a) => a.isSystem).map((a) => a.id));
  const at = input.asOf.toISOString();
  const lines: NetWorthLine[] = [];
  const unvalued: UnvaluedLine[] = [];
  let total = d("0");

  for (const b of input.balances) {
    if ((b.kind !== "ASSET" && b.kind !== "LIABILITY") || system.has(b.accountId)) continue;
    if (b.currency === undefined || d(b.native).isZero()) continue;
    const base = { accountId: b.accountId, name: b.name, kind: b.kind, currency: b.currency, native: b.native };
    const valued = valueAmount(input.rates, d(b.native), b.currency, input.display.code, input.asOf, input.policy, input.display.scale);
    if ("unvalued" in valued) {
      lines.push(base);
      unvalued.push({ accountId: b.accountId, currency: b.currency, at, reason: valued.unvalued });
      continue;
    }
    total = total.plus(valued.value);
    lines.push({
      ...base,
      value: valued.value,
      rate: valued.rate.rate,
      rateOrigin: valued.rate.origin,
      ...(valued.rate.rateId !== undefined && { rateId: valued.rate.rateId }),
    });
  }

  return {
    asOf: at,
    displayCurrency: input.display.code,
    basis: { rateSource: input.policy.source, maxAgeMs: input.policy.maxAgeMs, valuation: "closing rate" },
    lines,
    total: total.toFixed(input.display.scale),
    complete: unvalued.length === 0,
    unvalued,
  };
}
