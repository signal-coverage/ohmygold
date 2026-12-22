import { describe, expect, it } from "vitest";
import { InsufficientLotsError, newLot, type Lot } from "@/server/domain/lots/lots";
import { d } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { planConversion } from "@/server/domain/rules/conversion";
import { InvalidOperationError, type PlannedEntry } from "@/server/domain/rules/types";
import { ARS, USD, USDC, at, makeContext, makeLot } from "@/server/domain/testing/fixtures";

const lotA = (): Lot =>
  newLot({ accountId: "bank-usdc", id: "A", currency: "USDC", acquiredAt: at("2026-01-01T00:00:00Z"), qty: d("1000"), costFunctional: d("1200000.00"), sourcePostingRef: "p" });

const show = (postings: { accountId: string; amount: { toString(): string }; functionalAmount: { toString(): string } }[]) =>
  postings.map((p) => [p.accountId, p.amount.toString(), p.functionalAmount.toString()]);

const sum = (entry: PlannedEntry, pick: (p: PlannedEntry["postings"][number]) => ReturnType<typeof d>, code?: string) =>
  entry.postings.filter((p) => !code || p.currency.code === code).reduce((s, p) => s.plus(pick(p)), d("0"));

const usdcToUsd = { fromAccountId: "bank-usdc", toAccountId: "bank-usd", from: Money.of("1000", USDC), to: Money.of("998", USD) };

describe("planConversion", () => {
  it("reproduces the worked example: out leg at cost, in leg at executed value, FX to the gain account", () => {
    const { ctx } = makeContext({ lots: [lotA()] });
    const entry = planConversion(ctx, { ...usdcToUsd, executedFunctional: Money.of("1250000.00", ARS) });
    expect(show(entry.postings)).toEqual([
      ["bank-usdc", "-1000", "-1200000"],
      ["sys-fxclr-usdc", "1000", "1250000"],
      ["bank-usd", "998", "1250000"],
      ["sys-fxclr-usd", "-998", "-1250000"],
      ["sys-fx-gain", "-50000", "-50000"],
    ]);
    expect(sum(entry, (p) => p.functionalAmount).isZero()).toBe(true);
    expect(sum(entry, (p) => p.amount, "USDC").isZero()).toBe(true);
    expect(sum(entry, (p) => p.amount, "USD").isZero()).toBe(true);
    expect(entry.lotsCreated.map((l) => [l.currency, l.qtyInitial.toString(), l.costRemainingFunctional.toString()])).toEqual([["USD", "998", "1250000"]]);
    expect(entry.lotsAfter.find((l) => l.id === "A")?.qtyRemaining.toString()).toBe("0");
  });

  it("supports the way back: the USD lot is consumed at its executed cost", () => {
    const { ctx } = makeContext({ lots: [lotA()] });
    const first = planConversion(ctx, { ...usdcToUsd, executedFunctional: Money.of("1250000.00", ARS) });
    const { ctx: ctx2 } = makeContext({ lots: first.lotsAfter });
    const back = planConversion(ctx2, {
      fromAccountId: "bank-usd",
      toAccountId: "bank-usdc",
      from: Money.of("998", USD),
      to: Money.of("995", USDC),
      executedFunctional: Money.of("1260000.00", ARS),
    });
    expect(show(back.postings)[0]).toEqual(["bank-usd", "-998", "-1250000"]);
    expect(back.postings.find((p) => p.accountId === "sys-fx-gain")?.functionalAmount.toString()).toBe("-10000");
  });

  it("emits no FX posting when the executed value equals the carrying cost", () => {
    const { ctx } = makeContext({ lots: [lotA()] });
    const entry = planConversion(ctx, { ...usdcToUsd, executedFunctional: Money.of("1200000.00", ARS) });
    expect(entry.postings.map((p) => p.accountId)).toEqual(["bank-usdc", "sys-fxclr-usdc", "bank-usd", "sys-fxclr-usd"]);
  });

  it("needs no rate lookup when the executed value is given", () => {
    const { ctx, rateCalls } = makeContext({ rates: {}, lots: [lotA()] });
    const entry = planConversion(ctx, { ...usdcToUsd, executedFunctional: Money.of("1250000.00", ARS) });
    expect(entry.postings).toHaveLength(5);
    expect(rateCalls).toEqual([]);
  });

  it("values the executed amount at the out leg's spot when none is given", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1250" }, lots: [lotA()] });
    const entry = planConversion(ctx, usdcToUsd);
    expect(entry.postings[2].functionalAmount.toString()).toBe("1250000");
    expect(entry.postings[4].functionalAmount.toString()).toBe("-50000");
  });

  it("converts from the functional currency without lots, FX or rates", () => {
    const { ctx, rateCalls } = makeContext();
    const entry = planConversion(ctx, {
      fromAccountId: "bank-ars",
      toAccountId: "bank-usdc",
      from: Money.of("1200000.00", ARS),
      to: Money.of("1000", USDC),
    });
    expect(show(entry.postings)).toEqual([
      ["bank-ars", "-1200000", "-1200000"],
      ["sys-fxclr-ars", "1200000", "1200000"],
      ["bank-usdc", "1000", "1200000"],
      ["sys-fxclr-usdc", "-1000", "-1200000"],
    ]);
    expect(entry.consumptions).toEqual([]);
    expect(entry.lotsCreated.map((l) => l.costRemainingFunctional.toString())).toEqual(["1200000"]);
    expect(rateCalls).toEqual([]);
  });

  it("converts into the functional currency using the amount received as the executed value", () => {
    const { ctx } = makeContext({ lots: [lotA()] });
    const entry = planConversion(ctx, {
      fromAccountId: "bank-usdc",
      toAccountId: "bank-ars",
      from: Money.of("1000", USDC),
      to: Money.of("1250000.00", ARS),
    });
    expect(entry.postings.find((p) => p.accountId === "bank-ars")?.functionalAmount.toString()).toBe("1250000");
    expect(entry.postings.find((p) => p.accountId === "sys-fx-gain")?.functionalAmount.toString()).toBe("-50000");
    expect(entry.lotsCreated).toEqual([]);
  });

  it("values a fee in the converted currency at the executed rate, without a table lookup", () => {
    const { ctx, rateCalls } = makeContext({ rates: {}, lots: [lotA()] });
    const entry = planConversion(ctx, {
      fromAccountId: "bank-usdc",
      toAccountId: "bank-usd",
      from: Money.of("990", USDC),
      to: Money.of("988", USD),
      executedFunctional: Money.of("1188000.00", ARS),
      fee: { amount: Money.of("10", USDC), expenseAccountId: "expense-fees" },
    });
    expect(entry.postings.find((p) => p.accountId === "expense-fees")?.functionalAmount.toString()).toBe("12000");
    expect(entry.postings.find((p) => p.accountId === "sys-fx-gain")).toBeUndefined();
    expect(rateCalls).toEqual([]);
    expect(entry.consumptions.map((c) => c.qty.toString())).toEqual(["990", "10"]);
    expect(entry.lotsAfter.find((l) => l.id === "A")?.costRemainingFunctional.isZero()).toBe(true);
  });

  it("leaves zero functional cost when the whole native balance is converted (R20 invariant)", () => {
    const { ctx } = makeContext({ lots: [lotA()] });
    const entry = planConversion(ctx, { ...usdcToUsd, executedFunctional: Money.of("1250000.00", ARS) });
    const usdc = entry.lotsAfter.filter((l) => l.currency === "USDC");
    expect(usdc.every((l) => l.qtyRemaining.isZero() && l.costRemainingFunctional.isZero())).toBe(true);
  });

  it("rejects converting more than the lots hold", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1250" }, lots: [lotA()] });
    expect(() => planConversion(ctx, { ...usdcToUsd, from: Money.of("1001", USDC) })).toThrow(InsufficientLotsError);
  });

  it("rejects a conversion within one currency", () => {
    const { ctx } = makeContext({ lots: [lotA()] });
    expect(() =>
      planConversion(ctx, { fromAccountId: "bank-usdc", toAccountId: "wallet-usdc-2", from: Money.of("1", USDC), to: Money.of("1", USDC) }),
    ).toThrow(InvalidOperationError);
  });

  it("converts into the functional currency with a fee and no rate table entry", () => {
    const { ctx, rateCalls } = makeContext({ rates: {}, lots: [lotA()] });
    const entry = planConversion(ctx, {
      fromAccountId: "bank-usdc",
      toAccountId: "bank-ars",
      from: Money.of("990", USDC),
      to: Money.of("1237500.00", ARS),
      fee: { amount: Money.of("10", USDC), expenseAccountId: "expense-fees" },
    });
    expect(entry.postings.find((p) => p.accountId === "expense-fees")?.functionalAmount.toString()).toBe("12500");
    expect(rateCalls).toEqual([]);
  });

  it("rejects a fee in a currency other than the one converted from", () => {
    const { ctx } = makeContext({ lots: [lotA()] });
    expect(() =>
      planConversion(ctx, { ...usdcToUsd, executedFunctional: Money.of("1250000.00", ARS), fee: { amount: Money.of("1", USD), expenseAccountId: "expense-fees" } }),
    ).toThrow(InvalidOperationError);
  });

  it("rejects converting more than the source account holds", () => {
    const lots = [makeLot({ id: "W", accountId: "wallet-usdc-2", qty: "1000", cost: "1200000.00", when: "2026-01-01T00:00:00Z" })];
    const { ctx } = makeContext({ lots });
    expect(() => planConversion(ctx, { ...usdcToUsd, executedFunctional: Money.of("1250000.00", ARS) })).toThrow(InsufficientLotsError);
  });
});

describe("planConversion per-account lots", () => {
  it("creates the new lot in the receiving account", () => {
    const { ctx } = makeContext({ lots: [lotA()] });
    const entry = planConversion(ctx, {
      fromAccountId: "bank-usdc",
      toAccountId: "bank-ars",
      from: Money.of("10", USDC),
      to: Money.of("12000.00", ARS),
    });
    expect(entry.lotsCreated).toEqual([]);
    const usd = planConversion(makeContext({ lots: [lotA()], rates: { "USDC/ARS": "1200" } }).ctx, {
      fromAccountId: "bank-usdc",
      toAccountId: "bank-usd",
      from: Money.of("10", USDC),
      to: Money.of("9.60", USD),
      executedFunctional: Money.of("12000.00", ARS),
    });
    expect(usd.lotsCreated.map((l) => l.accountId)).toEqual(["bank-usd"]);
  });

  it("does not consume the lots of another account holding the same currency", () => {
    const lots = [makeLot({ id: "W", accountId: "wallet-usdc-2", qty: "500", cost: "500000.00", when: "2025-01-01T00:00:00Z" }), lotA()];
    const { ctx } = makeContext({ lots });
    const entry = planConversion(ctx, {
      fromAccountId: "bank-usdc",
      toAccountId: "bank-ars",
      from: Money.of("10", USDC),
      to: Money.of("12000.00", ARS),
    });
    expect(entry.consumptions.map((c) => c.lotId)).toEqual(["A"]);
  });
});
