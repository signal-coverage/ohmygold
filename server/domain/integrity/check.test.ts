import { describe, expect, it } from "vitest";
import { GENESIS_HASH, chainHash, type AuditRow } from "@/server/domain/audit/chain";
import { checkIntegrity, type IntegrityCode, type IntegritySnapshot } from "@/server/domain/integrity/check";
import { computeBalances } from "@/server/domain/integrity/balances";
import type { Account, PostedEntry } from "@/server/domain/ledger/types";
import { d } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { planReversal } from "@/server/domain/reversal/reverse";
import { planConversion } from "@/server/domain/rules/conversion";
import { planIncome } from "@/server/domain/rules/income";
import { ARS, LEDGER_ID, USD, USDC, at, makeAccounts, makeContext, postEntry } from "@/server/domain/testing/fixtures";

function auditRows(): AuditRow[] {
  const rows: AuditRow[] = [];
  let prev = GENESIS_HASH;
  for (let seq = 1; seq <= 3; seq++) {
    const payload = { entry: `E${seq}` };
    const hash = chainHash(prev, payload);
    rows.push({ seq, prevHash: prev, hash, payload });
    prev = hash;
  }
  return rows;
}

/** Salary 1000 USDC, conversion to USD (worked example), then a reversal of the conversion. */
function cleanSnapshot(): IntegritySnapshot {
  const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" }, idPrefix: "s" });
  const salary = planIncome(ctx, { assetAccountId: "bank-usdc", incomeLines: [{ accountId: "income-salary", amount: Money.of("1000", USDC) }] });
  const { ctx: ctx2 } = makeContext({ lots: salary.lotsAfter, idPrefix: "c" });
  const conv = planConversion(ctx2, {
    fromAccountId: "bank-usdc",
    toAccountId: "bank-usd",
    from: Money.of("1000", USDC),
    to: Money.of("998", USD),
    executedFunctional: Money.of("1250000.00", ARS),
  });
  const e1 = postEntry(salary, { id: "E1", seq: 1, effectiveAt: at("2026-03-10T12:00:00Z") });
  const e2 = postEntry(conv, { id: "E2", seq: 2, effectiveAt: at("2026-03-10T13:00:00Z") });
  const reversal = planReversal({
    original: e2,
    originalIsReversal: false,
    alreadyReversed: false,
    consumptionsByOriginal: conv.consumptions,
    lotsCreatedByOriginal: conv.lotsCreated.map((l) => l.id),
    lots: conv.lotsAfter,
    functionalCode: "ARS",
    balances: new Map([...computeBalances([e1, e2])].map(([id, b]) => [id, b.native])),
    now: at("2026-03-11T13:00:00Z"),
    timezone: "America/Argentina/Buenos_Aires",
    ledgerStatus: "ACTIVE",
    accounts: makeAccounts(),
  });
  const e3 = postEntry(
    { postings: reversal.mirror, lotsCreated: [], consumptions: [], lotsAfter: [] },
    { id: "E3", seq: 3, effectiveAt: reversal.effectiveAt, kind: "REVERSAL", reversesEntryId: "E2" },
  );
  return {
    ledgerId: LEDGER_ID,
    functional: ARS,
    accounts: [...makeAccounts().values()],
    entries: [e1, e2, e3],
    assertions: [{ accountId: "bank-usdc", asOf: at("2026-03-10T12:30:00Z"), nativeAmount: d("1000") }],
    audit: auditRows(),
  };
}

const codes = (s: IntegritySnapshot): IntegrityCode[] => checkIntegrity(s).map((f) => f.code);

function withEntry(s: IntegritySnapshot, id: string, change: (e: PostedEntry) => PostedEntry): IntegritySnapshot {
  return { ...s, entries: s.entries.map((e) => (e.id === id ? change(e) : e)) };
}

function withPosting(s: IntegritySnapshot, entryId: string, index: number, patch: Partial<PostedEntry["postings"][number]>) {
  return withEntry(s, entryId, (e) => ({ ...e, postings: e.postings.map((p, i) => (i === index ? { ...p, ...patch } : p)) }));
}

function withAccount(s: IntegritySnapshot, id: string, patch: Partial<Account>): IntegritySnapshot {
  return { ...s, accounts: s.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)) };
}

describe("computeBalances", () => {
  it("sums native and functional per account", () => {
    const balances = computeBalances(cleanSnapshot().entries);
    expect(balances.get("bank-usdc")?.native.toString()).toBe("1000");
    expect(balances.get("bank-usdc")?.functional.toString()).toBe("1200000");
    expect(balances.get("bank-usd")?.native.toString()).toBe("0");
  });
});

describe("checkIntegrity", () => {
  it("finds nothing wrong in a consistent ledger", () => {
    expect(checkIntegrity(cleanSnapshot())).toEqual([]);
  });

  it("flags an entry whose functional amounts do not sum to zero", () => {
    const s = withPosting(cleanSnapshot(), "E2", 0, { functionalAmount: d("-1199999") });
    expect(codes(s)).toContain("ENTRY_NOT_BALANCED");
  });

  it("tolerates one minor unit of rate rounding but not five", () => {
    const base = cleanSnapshot();
    const e1 = base.entries[0].postings[0];
    const within = withPosting(base, "E1", 0, { functionalAmount: e1.functionalAmount.plus("0.01") });
    expect(codes(within)).not.toContain("RATE_MISMATCH");
    const beyond = withPosting(base, "E1", 0, { functionalAmount: e1.functionalAmount.plus("0.05") });
    expect(codes(beyond)).toContain("RATE_MISMATCH");
  });

  it("flags native amounts that do not net to zero per currency", () => {
    const s = withPosting(cleanSnapshot(), "E1", 0, { amount: d("1001") });
    expect(codes(s)).toContain("CURRENCY_NOT_NETTED");
  });

  it("flags a posting whose currency differs from its asset account", () => {
    const s = withPosting(cleanSnapshot(), "E1", 0, { accountId: "bank-usd" });
    expect(codes(s)).toContain("ACCOUNT_CURRENCY_MISMATCH");
  });

  it("flags references to another ledger", () => {
    expect(codes(withAccount(cleanSnapshot(), "bank-usdc", { ledgerId: "other" }))).toContain("CROSS_LEDGER_REFERENCE");
  });

  it("flags a reversal that is not an exact mirror", () => {
    const base = cleanSnapshot();
    const s = withPosting(base, "E3", 0, { amount: base.entries[2].postings[0].amount.plus(1) });
    expect(codes(s)).toContain("REVERSAL_NOT_MIRROR");
  });

  it("flags a gap in the entry sequence", () => {
    expect(codes(withEntry(cleanSnapshot(), "E3", (e) => ({ ...e, seq: 4 })))).toContain("SEQ_GAP");
  });

  it("flags a closed account that still has a balance", () => {
    expect(codes(withAccount(cleanSnapshot(), "bank-usdc", { status: "CLOSED" }))).toContain("CLOSED_ACCOUNT_NONZERO");
  });

  it("judges a closed foreign account by its native balance only (lots are ledger-wide)", () => {
    const base = cleanSnapshot();
    const e1 = base.entries[0].postings[0];
    const drifted = withPosting({ ...base, entries: base.entries.slice(0, 2) }, "E1", 0, { functionalAmount: e1.functionalAmount.plus("100000") });
    expect(codes(withAccount(drifted, "bank-usdc", { status: "CLOSED" }))).not.toContain("CLOSED_ACCOUNT_NONZERO");
  });

  it("flags a balance assertion that disagrees with the derived balance as of its date", () => {
    const s = cleanSnapshot();
    const bad = { ...s, assertions: [{ ...s.assertions[0], nativeAmount: d("1001") }] };
    expect(codes(bad)).toContain("ASSERTION_MISMATCH");
  });

  it("flags a currency with zero native balance but non-zero functional balance (R20)", () => {
    const base = cleanSnapshot();
    const withoutReversal = { ...base, entries: base.entries.slice(0, 2) };
    const s = withPosting(withoutReversal, "E2", 0, { functionalAmount: d("-1150000") });
    expect(codes(s)).toContain("CURRENCY_INVARIANT");
  });

  it("flags a broken audit chain", () => {
    const s = cleanSnapshot();
    const audit = (s.audit ?? []).map((row, i) => (i === 1 ? { ...row, payload: { entry: "FORGED" } } : row));
    expect(codes({ ...s, audit })).toContain("AUDIT_CHAIN_BROKEN");
  });
});
