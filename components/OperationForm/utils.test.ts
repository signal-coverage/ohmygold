import { describe, expect, it } from "vitest";
import { commandSchema, emptyValues, rateNeeded } from "@/components/OperationForm/utils";
import type { Book, OperationType, OperationValues } from "@/components/OperationForm/types";
import { ACCOUNTS, BANK_ARS, BANK_EUR, BANK_USD, CARD_ARS, CASH_ARS, FEES, FOOD, SALARY, WALLET_USD } from "@/lib/testing/accounts";
import { parsePostCommand, requireUuidAccountIds } from "@/server/application/commands";

const book: Book = {
  accounts: ACCOUNTS,
  currencies: [
    { code: "ARS", scale: 2 },
    { code: "USD", scale: 2 },
    { code: "EUR", scale: 2 },
  ],
  functional: { code: "ARS", scale: 2 },
};
const AT = { date: "2026-12-23", time: "10:00" };
const values = (over: Partial<OperationValues>): OperationValues => ({ ...emptyValues(book), at: AT, description: "Thing", ...over });
const run = (type: OperationType, over: Partial<OperationValues>, in_: Book = book) => commandSchema(type, in_).safeParse(values(over));

/** The command, after proving the server's own schema takes it as it is. */
function command(type: OperationType, over: Partial<OperationValues>, in_?: Book) {
  const built = run(type, over, in_);
  if (!built.success) throw built.error;
  requireUuidAccountIds(parsePostCommand({ ...built.data, idempotencyKey: "k" }));
  return built.data;
}
const problems = (type: OperationType, over: Partial<OperationValues>) => {
  const built = run(type, over);
  return Object.fromEntries((built.error?.issues ?? []).map((issue) => [issue.path[0], issue.message]));
};
const usd = (amount: string) => ({ currency: "USD", amount });
const ars = (amount: string) => ({ currency: "ARS", amount });
const common = { effectiveAt: "2026-12-23T10:00:00Z", description: "Thing" };

describe("commands", () => {
  it("income: the amount is in the currency of the account", () => {
    expect(command("INCOME", { accountId: BANK_USD.id, categoryId: SALARY.id, amount: "100,50" })).toEqual({
      ...common,
      type: "INCOME",
      assetAccountId: BANK_USD.id,
      incomeLines: [{ accountId: SALARY.id, amount: usd("100.50") }],
    });
  });

  it("expense", () => {
    expect(command("EXPENSE", { accountId: BANK_ARS.id, categoryId: FOOD.id, amount: "20" })).toEqual({
      ...common,
      type: "EXPENSE",
      assetAccountId: BANK_ARS.id,
      lines: [{ accountId: FOOD.id, amount: ars("20") }],
    });
  });

  it("transfer, with and without a fee", () => {
    const move = { accountId: BANK_ARS.id, toAccountId: CASH_ARS.id, amount: "50" };
    const plain = { ...common, type: "TRANSFER", fromAccountId: BANK_ARS.id, toAccountId: CASH_ARS.id, amount: ars("50") };
    expect(command("TRANSFER", { ...move, feeAmount: "9" })).toEqual(plain);
    expect(command("TRANSFER", { ...move, hasFee: true, feeAmount: "1,5" })).toEqual({ ...plain, fee: { amount: ars("1.5"), expenseAccountId: FEES.id } });
  });

  it("conversion: each side in its own currency, the fee in the one given up", () => {
    expect(command("CONVERSION", { accountId: BANK_USD.id, toAccountId: BANK_ARS.id, amount: "10", toAmount: "13000", hasFee: true, feeAmount: "1", executed: "77" })).toEqual({
      ...common,
      type: "CONVERSION",
      fromAccountId: BANK_USD.id,
      toAccountId: BANK_ARS.id,
      from: usd("10"),
      to: ars("13000"),
      fee: { amount: usd("1"), expenseAccountId: FEES.id },
    });
  });

  it("conversion between two foreign currencies can state its value", () => {
    const swap = { accountId: BANK_USD.id, toAccountId: BANK_EUR.id, amount: "10", toAmount: "9" };
    expect(command("CONVERSION", { ...swap, executed: "13000" })).toMatchObject({ executedFunctional: ars("13000") });
    expect(command("CONVERSION", swap)).not.toHaveProperty("executedFunctional");
  });

  it("opening balance: the cost only for a foreign currency", () => {
    expect(command("OPENING_BALANCE", { accountId: CARD_ARS.id, amount: "5", costKind: "EXPLICIT", cost: "1" })).toEqual({ ...common, type: "OPENING_BALANCE", accountId: CARD_ARS.id, amount: ars("5") });
    expect(command("OPENING_BALANCE", { accountId: BANK_USD.id, amount: "5", costKind: "EXPLICIT", cost: "6000" })).toMatchObject({ cost: { kind: "EXPLICIT", functional: ars("6000") } });
    expect(command("OPENING_BALANCE", { accountId: BANK_USD.id, amount: "5", costKind: "ASSUMED_AT_MARKET" })).toMatchObject({ cost: { kind: "ASSUMED_AT_MARKET" } });
  });

  it("adjustment", () => {
    expect(command("ADJUSTMENT", { accountId: CASH_ARS.id, amount: "3", direction: "DECREASE", reason: " Counted " })).toEqual({
      ...common,
      type: "ADJUSTMENT",
      accountId: CASH_ARS.id,
      direction: "DECREASE",
      amount: ars("3"),
      reason: "Counted",
    });
  });
});

describe("problems", () => {
  it.each<[OperationType, string[]]>([
    ["INCOME", ["accountId", "categoryId", "amount", "description"]],
    ["EXPENSE", ["accountId", "categoryId", "amount", "description"]],
    ["TRANSFER", ["accountId", "toAccountId", "amount", "description"]],
    ["CONVERSION", ["accountId", "toAccountId", "amount", "toAmount", "description"]],
    ["OPENING_BALANCE", ["accountId", "amount", "description"]],
    ["ADJUSTMENT", ["accountId", "amount", "direction", "reason", "description"]],
  ])("%s asks for every required field at once", (type, fields) => {
    expect(Object.keys(problems(type, { description: "" })).sort()).toEqual([...fields].sort());
  });

  it("refuses more decimals than the currency of the account has", () => {
    expect(problems("EXPENSE", { accountId: BANK_ARS.id, categoryId: FOOD.id, amount: "1,234" })).toEqual({ amount: "Los importes en ARS tienen como máximo 2 decimales." });
  });

  it("reads a dot as thousands and refuses one that is anything else", () => {
    const spend = { accountId: BANK_ARS.id, categoryId: FOOD.id };
    expect(command("EXPENSE", { ...spend, amount: "1.500" })).toMatchObject({ lines: [{ amount: ars("1500") }] });
    expect(problems("EXPENSE", { ...spend, amount: "10.50" })).toEqual({ amount: "El punto solo separa los miles, como en 1.500. Para los decimales use la coma, como en 1.234,50." });
  });

  it("refuses a transfer to the same account or to another currency, and a conversion within one", () => {
    expect(problems("TRANSFER", { accountId: BANK_ARS.id, toAccountId: BANK_ARS.id, amount: "1" })).toHaveProperty("toAccountId");
    expect(problems("TRANSFER", { accountId: BANK_ARS.id, toAccountId: BANK_USD.id, amount: "1" })).toHaveProperty("toAccountId");
    expect(problems("CONVERSION", { accountId: BANK_USD.id, toAccountId: WALLET_USD.id, amount: "1", toAmount: "1" })).toHaveProperty("toAccountId");
  });

  it("asks a foreign opening balance for its cost (R21)", () => {
    const opening = { accountId: BANK_USD.id, amount: "5" };
    expect(problems("OPENING_BALANCE", opening)).toHaveProperty("costKind");
    expect(problems("OPENING_BALANCE", { ...opening, costKind: "EXPLICIT" })).toHaveProperty("cost");
  });

  it("asks a fee for its amount", () => {
    expect(problems("TRANSFER", { accountId: BANK_ARS.id, toAccountId: CASH_ARS.id, amount: "1", hasFee: true })).toEqual({ feeAmount: "Ingrese un importe." });
  });
});

describe("rates", () => {
  const spend = { accountId: BANK_USD.id, categoryId: FOOD.id, amount: "1" };

  it("knows which currency the server will look up", () => {
    const needed = (type: OperationType, over: Partial<OperationValues>) => rateNeeded(type, values(over), book);
    expect(needed("EXPENSE", spend)).toBe("USD");
    expect(needed("EXPENSE", { accountId: BANK_ARS.id })).toBeUndefined();
    expect(needed("TRANSFER", { accountId: BANK_USD.id })).toBeUndefined();
    expect(needed("TRANSFER", { accountId: BANK_USD.id, hasFee: true })).toBe("USD");
    expect(needed("CONVERSION", { accountId: BANK_USD.id, toAccountId: BANK_ARS.id })).toBeUndefined();
    expect(needed("CONVERSION", { accountId: BANK_USD.id, toAccountId: BANK_EUR.id })).toBe("USD");
    expect(needed("CONVERSION", { accountId: BANK_USD.id, toAccountId: BANK_EUR.id, executed: "5" })).toBeUndefined();
    expect(needed("OPENING_BALANCE", { accountId: BANK_USD.id, costKind: "EXPLICIT" })).toBeUndefined();
    expect(needed("OPENING_BALANCE", { accountId: BANK_USD.id, costKind: "ASSUMED_AT_MARKET" })).toBe("USD");
    expect(needed("ADJUSTMENT", { accountId: BANK_USD.id, direction: "INCREASE" })).toBe("USD");
    expect(needed("ADJUSTMENT", { accountId: BANK_USD.id, direction: "DECREASE" })).toBeUndefined();
  });

  it("sends an override with its reason, and never one typed for another currency", () => {
    const override = { overrideBase: "USD", overrideRate: "1.300,123456", overrideReason: "Paid at the kiosk" };
    expect(command("EXPENSE", { ...spend, ...override })).toMatchObject({ rateOverrides: [{ base: "USD", quote: "ARS", rate: "1300.123456", reason: "Paid at the kiosk" }] });
    expect(command("EXPENSE", { ...spend, ...override, accountId: BANK_EUR.id })).not.toHaveProperty("rateOverrides");
  });

  it("requires a rate above zero and a reason", () => {
    expect(problems("EXPENSE", { ...spend, overrideBase: "USD", overrideRate: "0" })).toEqual({
      overrideRate: "Ingrese un tipo de cambio mayor que cero, por ejemplo 1.250,50.",
      overrideReason: "Indique por qué corresponde este tipo de cambio.",
    });
  });
});

describe("dates", () => {
  const spend = { accountId: BANK_ARS.id, categoryId: FOOD.id, amount: "1" };

  it("keeps the exact instant of the original while its minute is left alone", () => {
    const correcting = { ...book, originalAt: "2026-12-23T10:00:42.500Z" };
    expect(command("EXPENSE", spend, correcting).effectiveAt).toBe("2026-12-23T10:00:42.500Z");
    expect(command("EXPENSE", { ...spend, at: { ...AT, time: "10:01" } }, correcting).effectiveAt).toBe("2026-12-23T10:01:00Z");
  });
});
