import { describe, expect, it } from "vitest";
import { newLot, type Lot } from "@/server/domain/lots/lots";
import { d } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { planAdjustment } from "@/server/domain/rules/adjustment";
import { planConversion } from "@/server/domain/rules/conversion";
import { planExpense } from "@/server/domain/rules/expense";
import { planTransfer } from "@/server/domain/rules/transfer";
import type { PlannedEntry } from "@/server/domain/rules/types";
import { ARS, USDC, at, makeContext } from "@/server/domain/testing/fixtures";

const lot = (id: string, qty: string, cost: string, when: string): Lot =>
  newLot({ accountId: "bank-usdc", id, currency: "USDC", acquiredAt: at(when), qty: d(qty), costFunctional: d(cost), sourcePostingRef: "p" });

const LOTS = [lot("A", "10", "10000.00", "2026-01-01T00:00:00Z"), lot("B", "1000", "1200000.00", "2026-02-01T00:00:00Z")];
const RATES = { "USDC/ARS": "1250" };

/** Each consumption must point at the posting that drains the account, and the consumed quantity must match that posting. */
function expectEveryConsumptionPointsAtItsPosting(entry: PlannedEntry): void {
  expect(entry.consumptions.length).toBeGreaterThan(0);
  const byRef = new Map<string, ReturnType<typeof d>>();
  for (const c of entry.consumptions) {
    expect(c.postingRef).toMatch(/^posting#\d+$/);
    byRef.set(c.postingRef, (byRef.get(c.postingRef) ?? d("0")).plus(c.qty));
  }
  for (const [ref, qty] of byRef) {
    const posting = entry.postings[Number(ref.slice("posting#".length))];
    expect(posting, ref).toBeDefined();
    expect(posting?.accountId).toBe("bank-usdc");
    expect(posting?.amount.negated().toString(), ref).toBe(qty.toString());
  }
}

describe("lot consumptions name the posting they belong to", () => {
  it("transfer with a fee: the fee lots point at the fee credit, the moved lots at the source posting", () => {
    const { ctx } = makeContext({ rates: RATES, lots: LOTS });
    const entry = planTransfer(ctx, {
      fromAccountId: "bank-usdc",
      toAccountId: "wallet-usdc-2",
      amount: Money.of("100", USDC),
      fee: { amount: Money.of("1", USDC), expenseAccountId: "expense-fees" },
    });
    expectEveryConsumptionPointsAtItsPosting(entry);
    expect(new Set(entry.consumptions.map((c) => c.postingRef)).size).toBe(2);
  });

  it("transfer without a fee", () => {
    const { ctx } = makeContext({ rates: RATES, lots: LOTS });
    expectEveryConsumptionPointsAtItsPosting(
      planTransfer(ctx, { fromAccountId: "bank-usdc", toAccountId: "wallet-usdc-2", amount: Money.of("100", USDC) }),
    );
  });

  it("expense", () => {
    const { ctx } = makeContext({ rates: RATES, lots: LOTS });
    expectEveryConsumptionPointsAtItsPosting(
      planExpense(ctx, { assetAccountId: "bank-usdc", lines: [{ accountId: "expense-food", amount: Money.of("12", USDC) }] }),
    );
  });

  it("conversion with a fee", () => {
    const { ctx } = makeContext({ rates: RATES, lots: LOTS });
    const entry = planConversion(ctx, {
      fromAccountId: "bank-usdc",
      toAccountId: "bank-ars",
      from: Money.of("100", USDC),
      to: Money.of("125000", ARS),
      fee: { amount: Money.of("1", USDC), expenseAccountId: "expense-fees" },
    });
    expectEveryConsumptionPointsAtItsPosting(entry);
    expect(new Set(entry.consumptions.map((c) => c.postingRef)).size).toBe(2);
  });

  it("adjustment decrease", () => {
    const { ctx } = makeContext({ rates: RATES, lots: LOTS });
    expectEveryConsumptionPointsAtItsPosting(
      planAdjustment(ctx, { accountId: "bank-usdc", direction: "DECREASE", amount: Money.of("15", USDC), reason: "recount" }),
    );
  });
});
