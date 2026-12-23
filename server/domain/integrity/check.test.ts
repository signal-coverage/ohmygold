import { describe, expect, it } from "vitest";
import { GENESIS_HASH, chainHash, type AuditRow } from "@/server/domain/audit/chain";
import { checkIntegrity, type IntegrityCode, type IntegritySnapshot } from "@/server/domain/integrity/check";
import { computeBalances } from "@/server/domain/integrity/balances";
import type { Account, PostedEntry } from "@/server/domain/ledger/types";
import { d } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { planReversal } from "@/server/domain/reversal/reverse";
import { planConversion } from "@/server/domain/rules/conversion";
import { planExpense } from "@/server/domain/rules/expense";
import { planIncome } from "@/server/domain/rules/income";
import { planTransfer } from "@/server/domain/rules/transfer";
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
    now: at("2026-03-11T13:00:00Z"),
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
    lots: reversal.lotsAfter,
    consumptions: conv.consumptions.map((c) => ({ lotId: c.lotId, entryId: "E2", qty: c.qty, costFunctional: c.costFunctional })),
  };
}

/** Salary 1000 USDC into the bank, 400 moved to a wallet, then 10 USDC spent from the wallet. */
function transferSnapshot(moveQty = "400"): IntegritySnapshot {
  const rates = { "USDC/ARS": "1200" };
  const salary = planIncome(makeContext({ rates, idPrefix: "a" }).ctx, {
    assetAccountId: "bank-usdc",
    incomeLines: [{ accountId: "income-salary", amount: Money.of("1000", USDC) }],
  });
  const moved = planTransfer(makeContext({ rates, lots: salary.lotsAfter, idPrefix: "b" }).ctx, {
    fromAccountId: "bank-usdc",
    toAccountId: "wallet-usdc-2",
    amount: Money.of(moveQty, USDC),
  });
  const spent = planExpense(makeContext({ rates: { "USDC/ARS": "1300" }, lots: moved.lotsAfter, idPrefix: "c" }).ctx, {
    assetAccountId: "wallet-usdc-2",
    lines: [{ accountId: "expense-food", amount: Money.of("10", USDC) }],
  });
  return {
    ledgerId: LEDGER_ID,
    functional: ARS,
    accounts: [...makeAccounts().values()],
    entries: [
      postEntry(salary, { id: "E1", seq: 1, effectiveAt: at("2026-03-10T12:00:00Z") }),
      postEntry(moved, { id: "E2", seq: 2, effectiveAt: at("2026-03-10T13:00:00Z") }),
      postEntry(spent, { id: "E3", seq: 3, effectiveAt: at("2026-03-10T14:00:00Z") }),
    ],
    assertions: [],
    lots: spent.lotsAfter,
    consumptions: [
      ...moved.consumptions.map((c) => ({ lotId: c.lotId, entryId: "E2", qty: c.qty, costFunctional: c.costFunctional })),
      ...spent.consumptions.map((c) => ({ lotId: c.lotId, entryId: "E3", qty: c.qty, costFunctional: c.costFunctional })),
    ],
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

  it("raises the net worth bridge mismatch together with the unbalanced entry when one posting is off by a minor unit", () => {
    const base = cleanSnapshot();
    const posting = base.entries[0].postings[0];
    const tampered = withPosting(base, "E1", 0, { functionalAmount: posting.functionalAmount.plus("0.01") });
    expect(codes(tampered)).toEqual(expect.arrayContaining(["ENTRY_NOT_BALANCED", "NET_WORTH_BRIDGE_MISMATCH"]));
    expect(codes(base)).not.toContain("NET_WORTH_BRIDGE_MISMATCH");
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

  it("flags a closed foreign account with zero native but leftover functional value", () => {
    const base = cleanSnapshot();
    const e1 = base.entries[0].postings[0];
    const drifted = withPosting({ ...base, entries: base.entries.slice(0, 2) }, "E1", 0, { functionalAmount: e1.functionalAmount.plus("100000") });
    expect(codes(withAccount(drifted, "bank-usdc", { status: "CLOSED" }))).toContain("CLOSED_ACCOUNT_NONZERO");
  });

  it("flags a balance assertion that disagrees with the derived balance as of its date", () => {
    const s = cleanSnapshot();
    const bad = { ...s, assertions: [{ ...s.assertions[0], nativeAmount: d("1001") }] };
    expect(codes(bad)).toContain("ASSERTION_MISMATCH");
  });

  it("writes the figures of a finding for people, but those of a mismatch as plain decimals the client reads", () => {
    const s = cleanSnapshot();
    const tiny = { ...s, assertions: [{ ...s.assertions[0], nativeAmount: d("0.000000000000000001") }] };
    expect(checkIntegrity(tiny).find((f) => f.code === "ASSERTION_MISMATCH")?.message).toMatch(/^Se declaró 0\.000000000000000001 y la contabilidad da [0-9]+ al /);

    const source = s.entries[0].postings[0];
    const drifted = withPosting({ ...s, entries: s.entries.slice(0, 2) }, "E1", 0, { functionalAmount: source.functionalAmount.plus("1000.5") });
    expect(checkIntegrity(drifted).find((f) => f.code === "ENTRY_NOT_BALANCED")?.message).toBe("El asiento E1 suma 1.000,5 en moneda funcional");
    expect(checkIntegrity(drifted).find((f) => f.code === "NET_WORTH_BRIDGE_MISMATCH")?.message).toMatch(/^El patrimonio neto contable -?[0-9]{1,3}(\.[0-9]{3})*(,[0-9]+)? difiere de .*\(-?[0-9]{1,3}(\.[0-9]{3})*(,[0-9]+)?\)$/);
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

  it("finds nothing wrong after a transfer and a spend from the destination, lots included", () => {
    expect(checkIntegrity(transferSnapshot())).toEqual([]);
  });

  it("flags lots that disagree with the account's native balance", () => {
    const base = transferSnapshot();
    const lots = (base.lots ?? []).map((l) => (l.accountId === "wallet-usdc-2" && !l.voided ? { ...l, qtyRemaining: l.qtyRemaining.minus(1) } : l));
    const found = checkIntegrity({ ...base, lots }).filter((f) => f.code === "LOT_BALANCE_MISMATCH");
    expect(found.map((f) => f.accountId)).toEqual(["wallet-usdc-2"]);
  });

  it("flags lots whose remaining cost disagrees with the account's functional balance", () => {
    const base = transferSnapshot();
    const lots = (base.lots ?? []).map((l) => (l.accountId === "bank-usdc" ? { ...l, costRemainingFunctional: l.costRemainingFunctional.plus("0.01") } : l));
    const found = checkIntegrity({ ...base, lots }).filter((f) => f.code === "LOT_BALANCE_MISMATCH");
    expect(found.map((f) => f.accountId)).toEqual(["bank-usdc"]);
  });

  it("flags an open lot that sits in an account that cannot hold lots", () => {
    const base = transferSnapshot();
    const stray = { ...(base.lots ?? [])[0], id: "stray", accountId: "bank-ars" };
    expect(checkIntegrity({ ...base, lots: [...(base.lots ?? []), stray] }).map((f) => [f.code, f.accountId])).toContainEqual(["LOT_BALANCE_MISMATCH", "bank-ars"]);
  });

  it("flags a lot whose currency differs from its account's, even when the quantities still add up", () => {
    const base = transferSnapshot();
    const lots = (base.lots ?? []).map((l, i) => (i === 0 ? { ...l, currency: "USD" } : l));
    const target = (base.lots ?? [])[0].accountId;
    expect(checkIntegrity({ ...base, lots }).map((f) => [f.code, f.accountId])).toContainEqual(["LOT_BALANCE_MISMATCH", target]);
  });

  it("applies the R20 invariant per account, even when another account holds the currency", () => {
    const base = transferSnapshot("1000");
    const source = base.entries[1].postings[1];
    const tampered = withPosting(base, "E2", 1, { functionalAmount: source.functionalAmount.plus("1") });
    const found = checkIntegrity(tampered).filter((f) => f.code === "CURRENCY_INVARIANT");
    expect(found.map((f) => f.accountId)).toEqual(["bank-usdc"]);
  });

  describe("lot consumptions", () => {
    const consumed = (s: IntegritySnapshot) => checkIntegrity(s).filter((f) => f.code === "LOT_CONSUMPTION_MISMATCH");

    it("finds nothing wrong when every lot's drawdown equals what was consumed from it", () => {
      expect((transferSnapshot().consumptions ?? []).length).toBeGreaterThan(0);
      expect(consumed(transferSnapshot())).toEqual([]);
    });

    it("ignores consumptions of a reversed entry, whose lots were restored in place", () => {
      const s = cleanSnapshot();
      expect((s.consumptions ?? []).length).toBeGreaterThan(0);
      expect(checkIntegrity(s)).toEqual([]);
    });

    it("flags a lot drawn down without any consumption recorded", () => {
      const base = transferSnapshot();
      const lots = (base.lots ?? []).map((l) => (l.accountId === "wallet-usdc-2" && !l.voided ? { ...l, qtyRemaining: l.qtyRemaining.minus(1) } : l));
      expect(consumed({ ...base, lots }).map((f) => f.message)).toHaveLength(1);
    });

    it("flags a recorded consumption the lot never reflected", () => {
      const base = transferSnapshot();
      const [first, ...rest] = base.consumptions ?? [];
      const bigger = { ...first, qty: first.qty.plus(1) };
      expect(consumed({ ...base, consumptions: [bigger, ...rest] })).toHaveLength(1);
    });

    it("flags a consumption that points at a lot that does not exist", () => {
      const base = transferSnapshot();
      const ghost = { lotId: "ghost", entryId: "E3", qty: d("1"), costFunctional: d("1200") };
      expect(consumed({ ...base, consumptions: [...(base.consumptions ?? []), ghost] })).toHaveLength(1);
    });

    it("skips voided lots", () => {
      const base = transferSnapshot();
      const lots = (base.lots ?? []).map((l) => (l.accountId === "wallet-usdc-2" ? { ...l, voided: true } : l));
      expect(consumed({ ...base, lots })).toEqual([]);
    });

    it("does not check consumptions when the snapshot carries none", () => {
      expect(consumed({ ...transferSnapshot(), consumptions: undefined })).toEqual([]);
    });
  });
});
