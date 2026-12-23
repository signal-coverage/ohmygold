import { describe, expect, it } from "vitest";
import { AccountClosedError, LedgerArchivedError, PeriodLockedError } from "@/server/domain/guards/postable";
import type { Account } from "@/server/domain/ledger/types";
import { newLot, type Lot } from "@/server/domain/lots/lots";
import { d } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import {
  AlreadyReversedError,
  CannotReverseReversalError,
  LotInUseError,
  ReversalDateError,
  planReversal,
  type ReversalInput,
} from "@/server/domain/reversal/reverse";
import { planConversion } from "@/server/domain/rules/conversion";
import { planExpense } from "@/server/domain/rules/expense";
import { planTransfer } from "@/server/domain/rules/transfer";
import { planIncome } from "@/server/domain/rules/income";
import type { PlannedEntry } from "@/server/domain/rules/types";
import { ARS, USD, USDC, at, makeAccounts, makeContext, postEntry } from "@/server/domain/testing/fixtures";

const TZ = "America/Argentina/Buenos_Aires";
const lotA = (): Lot =>
  newLot({ accountId: "bank-usdc", id: "A", currency: "USDC", acquiredAt: at("2026-01-01T00:00:00Z"), qty: d("1000"), costFunctional: d("1200000.00"), sourcePostingRef: "p" });

function conversion() {
  const { ctx } = makeContext({ lots: [lotA()] });
  const planned = planConversion(ctx, {
    fromAccountId: "bank-usdc",
    toAccountId: "bank-usd",
    from: Money.of("1000", USDC),
    to: Money.of("998", USD),
    executedFunctional: Money.of("1250000.00", ARS),
  });
  return planned;
}

function inputFor(planned: PlannedEntry, over: Partial<ReversalInput> = {}): ReversalInput {
  return {
    original: postEntry(planned, { id: "E1", seq: 1, effectiveAt: at("2026-03-10T12:00:00Z") }),
    originalIsReversal: false,
    alreadyReversed: false,
    consumptionsByOriginal: planned.consumptions,
    lotsCreatedByOriginal: planned.lotsCreated.map((l) => l.id),
    lots: planned.lotsAfter,
    now: at("2026-03-15T15:00:00Z"),
    timezone: TZ,
    ledgerStatus: "ACTIVE",
    accounts: makeAccounts(),
    ...over,
  };
}

describe("planReversal", () => {
  it("mirrors every posting exactly, keeping the original rate snapshots", () => {
    const planned = conversion();
    const plan = planReversal(inputFor(planned));
    expect(plan.mirror).toHaveLength(planned.postings.length);
    plan.mirror.forEach((m, i) => {
      const o = planned.postings[i];
      expect(m.accountId).toBe(o.accountId);
      expect(m.amount.plus(o.amount).isZero()).toBe(true);
      expect(m.functionalAmount.plus(o.functionalAmount).isZero()).toBe(true);
      expect(m.rate).toBe(o.rate);
    });
  });

  it("dates the mirror today by default, not at the original date", () => {
    const plan = planReversal(inputFor(conversion()));
    expect(plan.effectiveDate).toBe("2026-03-15");
    expect(plan.effectiveAt).toEqual(at("2026-03-15T15:00:00Z"));
  });

  it("rejects an explicit date before the original, which would leave the mirror without its original in between", () => {
    expect(() => planReversal(inputFor(conversion(), { requestedEffectiveAt: at("2026-03-10T11:59:59Z") }))).toThrow(ReversalDateError);
    expect(planReversal(inputFor(conversion(), { requestedEffectiveAt: at("2026-03-10T12:00:00Z") })).effectiveAt).toEqual(at("2026-03-10T12:00:00Z"));
  });

  it("rejects an explicit date in the future, where the original would stay in effect while shown as reversed", () => {
    expect(() => planReversal(inputFor(conversion(), { requestedEffectiveAt: at("2026-03-15T15:00:01Z") }))).toThrow(ReversalDateError);
    expect(planReversal(inputFor(conversion(), { requestedEffectiveAt: at("2026-03-15T15:00:00Z") })).effectiveAt).toEqual(at("2026-03-15T15:00:00Z"));
  });

  it("dates the mirror at the original's own instant when the original is future-dated", () => {
    const plan = planReversal(inputFor(conversion(), { now: at("2026-03-01T15:00:00Z") }));
    expect(plan.effectiveAt).toEqual(at("2026-03-10T12:00:00Z"));
  });

  it("rejects explicit backdating into a locked period", () => {
    expect(() =>
      planReversal(inputFor(conversion(), { requestedEffectiveAt: at("2026-03-11T15:00:00Z"), lockedThrough: "2026-03-12" })),
    ).toThrow(PeriodLockedError);
  });

  it("restores the consumed lot and voids the lot the original created", () => {
    const planned = conversion();
    const plan = planReversal(inputFor(planned));
    const a = plan.lotsAfter.find((l) => l.id === "A");
    expect([a?.qtyRemaining.toString(), a?.costRemainingFunctional.toString()]).toEqual(["1000", "1200000"]);
    expect(plan.lotsVoided).toEqual([planned.lotsCreated[0].id]);
    const usd = plan.lotsAfter.find((l) => l.id === planned.lotsCreated[0].id);
    expect([usd?.voided, usd?.qtyRemaining.toString()]).toEqual([true, "0"]);
  });

  it("restores a partially consumed lot exactly", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1250" }, lots: [lotA()] });
    const planned = planExpense(ctx, { assetAccountId: "bank-usdc", lines: [{ accountId: "expense-food", amount: Money.of("100", USDC) }] });
    const plan = planReversal(inputFor(planned));
    const a = plan.lotsAfter.find((l) => l.id === "A");
    expect([a?.qtyRemaining.toString(), a?.costRemainingFunctional.toString()]).toEqual(["1000", "1200000"]);
  });

  it("allows a posting to be reversed only once, and never a reversal", () => {
    expect(() => planReversal(inputFor(conversion(), { alreadyReversed: true }))).toThrow(AlreadyReversedError);
    expect(() => planReversal(inputFor(conversion(), { originalIsReversal: true }))).toThrow(CannotReverseReversalError);
  });

  it("refuses to reverse an operation whose lots a later operation already consumed", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" } });
    const salary = planIncome(ctx, { assetAccountId: "bank-usdc", incomeLines: [{ accountId: "income-salary", amount: Money.of("1000", USDC) }] });
    const { ctx: ctx2 } = makeContext({ lots: salary.lotsAfter, idPrefix: "conv" });
    const converted = planConversion(ctx2, {
      fromAccountId: "bank-usdc",
      toAccountId: "bank-usd",
      from: Money.of("1000", USDC),
      to: Money.of("998", USD),
      executedFunctional: Money.of("1250000.00", ARS),
    });
    expect(() => planReversal(inputFor(salary, { lots: converted.lotsAfter }))).toThrow(LotInUseError);
  });

  it("rejects a mirror into a closed account and into an archived ledger", () => {
    const accounts = makeAccounts();
    const bank = accounts.get("bank-usdc") as Account;
    accounts.set("bank-usdc", { ...bank, status: "CLOSED" });
    expect(() => planReversal(inputFor(conversion(), { accounts }))).toThrow(AccountClosedError);
    expect(() => planReversal(inputFor(conversion(), { ledgerStatus: "ARCHIVED" }))).toThrow(LedgerArchivedError);
  });

  it("refuses to reverse an income whose lot was moved to another account", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" } });
    const salary = planIncome(ctx, { assetAccountId: "bank-usdc", incomeLines: [{ accountId: "income-salary", amount: Money.of("1000", USDC) }] });
    const { ctx: ctx2 } = makeContext({ lots: salary.lotsAfter, idPrefix: "mv" });
    const moved = planTransfer(ctx2, { fromAccountId: "bank-usdc", toAccountId: "wallet-usdc-2", amount: Money.of("1000", USDC) });
    expect(() => planReversal(inputFor(salary, { lots: moved.lotsAfter }))).toThrow(LotInUseError);
  });
});

describe("planReversal of a lot move", () => {
  const moved = () => {
    const { ctx } = makeContext({ lots: [lotA()] });
    return planTransfer(ctx, { fromAccountId: "bank-usdc", toAccountId: "wallet-usdc-2", amount: Money.of("400", USDC) });
  };

  it("restores the source lots exactly and voids the destination lots", () => {
    const planned = moved();
    const plan = planReversal(inputFor(planned));
    const a = plan.lotsAfter.find((l) => l.id === "A");
    expect([a?.qtyRemaining.toString(), a?.costRemainingFunctional.toString()]).toEqual(["1000", "1200000"]);
    expect(plan.lotsVoided).toEqual(planned.lotsCreated.map((l) => l.id));
    const dest = plan.lotsAfter.filter((l) => l.accountId === "wallet-usdc-2");
    expect(dest.every((l) => l.voided && l.qtyRemaining.isZero() && l.costRemainingFunctional.isZero())).toBe(true);
  });

  it("refuses once the destination lot was partly spent", () => {
    const planned = moved();
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" }, lots: planned.lotsAfter, idPrefix: "sp" });
    const spent = planExpense(ctx, { assetAccountId: "wallet-usdc-2", lines: [{ accountId: "expense-food", amount: Money.of("10", USDC) }] });
    expect(() => planReversal(inputFor(planned, { lots: spent.lotsAfter }))).toThrow(LotInUseError);
  });
});
