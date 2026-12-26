import { describe, expect, it } from "vitest";
import { commandSchema, emptyValues, onlyCategoryChanged, rateLine, unsupportedReason } from "@/components/OperationForm/utils";
import type { Book, OperationType, OperationValues } from "@/components/OperationForm/types";
import { ACCOUNTS, BANK_ARS, BANK_EUR, BANK_USD, CARD_ARS, CASH_ARS, EARNINGS, FOOD, SPENDING, WALLET_USD, account } from "@/lib/testing/accounts";
import { CATEGORIES, EXCHANGE, GROCERIES, PAY, PHARMACY, SAVING } from "@/lib/testing/categories";
import { parsePostCommand, requireUuidAccountIds } from "@/server/application/commands";

const USDC = account(41, { name: "Stable", kind: "ASSET", currency: "USDC" });
const BTC = account(42, { name: "Coins", kind: "ASSET", currency: "BTC" });
const book: Book = {
  accounts: [...ACCOUNTS, USDC, BTC],
  categories: CATEGORIES,
  currencies: [
    { code: "ARS", scale: 2 },
    { code: "USD", scale: 2 },
    { code: "EUR", scale: 2 },
    { code: "USDC", scale: 6 },
    { code: "BTC", scale: 8 },
  ],
};
const AT = { date: "2026-12-23", time: "10:00" };
const values = (over: Partial<OperationValues>): OperationValues => ({ ...emptyValues(), at: AT, description: "Thing", ...over });
const run = (type: OperationType, over: Partial<OperationValues>, in_: Book = book) => commandSchema(type, in_).safeParse(values(over));

/** The command, after proving the server's own schema takes it as it is. */
function command(type: OperationType, over: Partial<OperationValues>, in_?: Book) {
  const built = run(type, over, in_);
  if (!built.success) throw built.error;
  requireUuidAccountIds(parsePostCommand({ ...built.data.command, idempotencyKey: "k" }));
  return built.data.command;
}
/** The category the command goes under, which travels beside it. */
const filedUnder = (type: OperationType, over: Partial<OperationValues>) => run(type, over).data?.categoryId;
const problems = (type: OperationType, over: Partial<OperationValues>, in_?: Book) => {
  const built = run(type, over, in_);
  return Object.fromEntries((built.error?.issues ?? []).map((issue) => [issue.path[0], issue.message]));
};
const usd = (amount: string) => ({ currency: "USD", amount });
const ars = (amount: string) => ({ currency: "ARS", amount });
const common = { effectiveAt: "2026-12-23T10:00:00Z", description: "Thing" };

describe("commands", () => {
  it("income: posts to the INCOME account, in the currency of the account, under its category", () => {
    const earned = { accountId: BANK_USD.id, categoryId: PAY.id, amount: "100,50" };
    expect(command("INCOME", earned)).toEqual({
      ...common,
      type: "INCOME",
      assetAccountId: BANK_USD.id,
      incomeLines: [{ accountId: EARNINGS.id, amount: usd("100.50") }],
    });
    expect(filedUnder("INCOME", earned)).toBe(PAY.id);
  });

  it("an expense builds lines on the EXPENSES account and requires the category", () => {
    const spent = { accountId: BANK_ARS.id, categoryId: GROCERIES.id, amount: "20" };
    expect(command("EXPENSE", spent)).toEqual({
      ...common,
      type: "EXPENSE",
      assetAccountId: BANK_ARS.id,
      lines: [{ accountId: SPENDING.id, amount: ars("20") }],
    });
    expect(filedUnder("EXPENSE", spent)).toBe(GROCERIES.id);
    expect(problems("EXPENSE", { ...spent, categoryId: null })).toEqual({ categoryId: "Elija una categoría." });
  });

  it("takes only a category of its own type, never an account", () => {
    const spent = { accountId: BANK_ARS.id, amount: "20" };
    for (const categoryId of [PAY.id, FOOD.id]) expect(problems("EXPENSE", { ...spent, categoryId })).toEqual({ categoryId: "Elija una categoría." });
  });

  it("files a transfer and a conversion under a category of theirs", () => {
    expect(filedUnder("TRANSFER", { accountId: BANK_ARS.id, toAccountId: CASH_ARS.id, amount: "50", categoryId: SAVING.id })).toBe(SAVING.id);
    expect(filedUnder("CONVERSION", { accountId: BANK_USD.id, toAccountId: BANK_ARS.id, amount: "10", toAmount: "13000", categoryId: EXCHANGE.id })).toBe(EXCHANGE.id);
  });

  it("sends no category for what has none, whatever another type left behind", () => {
    expect(filedUnder("OPENING_BALANCE", { accountId: CASH_ARS.id, amount: "5", categoryId: GROCERIES.id })).toBeUndefined();
    expect(filedUnder("ADJUSTMENT", { accountId: CASH_ARS.id, amount: "5", direction: "INCREASE", reason: "r", categoryId: GROCERIES.id })).toBeUndefined();
  });

  it("takes an empty note where a category titles the movement, and only there", () => {
    expect(command("EXPENSE", { accountId: BANK_ARS.id, categoryId: GROCERIES.id, amount: "1", description: "  " }).description).toBe("");
    expect(problems("OPENING_BALANCE", { accountId: CASH_ARS.id, amount: "5", description: " " })).toEqual({ description: "Describa la operación." });
    expect(problems("EXPENSE", { accountId: BANK_ARS.id, categoryId: GROCERIES.id, amount: "1", description: "x".repeat(501) })).toEqual({ description: "Use como máximo 500 caracteres." });
  });

  it("says why a book without the account to post to cannot record spending or income", () => {
    const old = { ...book, accounts: ACCOUNTS.filter((a) => a.id !== SPENDING.id && a.id !== EARNINGS.id) };
    for (const type of ["EXPENSE", "INCOME"] as const) expect(unsupportedReason(type, old)).toMatch(/antes de las categorías/);
    expect(unsupportedReason("TRANSFER", old)).toBeUndefined();
    expect(unsupportedReason("EXPENSE", book)).toBeUndefined();
    expect(problems("EXPENSE", { accountId: BANK_ARS.id, categoryId: GROCERIES.id, amount: "1" }, old)).toHaveProperty("accountId");
  });

  it("transfer", () => {
    expect(command("TRANSFER", { accountId: BANK_ARS.id, toAccountId: CASH_ARS.id, amount: "50", categoryId: SAVING.id })).toEqual({ ...common, type: "TRANSFER", fromAccountId: BANK_ARS.id, toAccountId: CASH_ARS.id, amount: ars("50") });
  });

  it("conversion: each side in its own currency, and nothing else about their value", () => {
    expect(command("CONVERSION", { accountId: USDC.id, toAccountId: BTC.id, amount: "1.000", toAmount: "0,0125", categoryId: EXCHANGE.id })).toEqual({
      ...common,
      type: "CONVERSION",
      fromAccountId: USDC.id,
      toAccountId: BTC.id,
      from: { currency: "USDC", amount: "1000" },
      to: { currency: "BTC", amount: "0.0125" },
    });
  });

  it("opening balance: the account and the amount, whatever the currency", () => {
    expect(command("OPENING_BALANCE", { accountId: BANK_USD.id, amount: "500" })).toEqual({ ...common, type: "OPENING_BALANCE", accountId: BANK_USD.id, amount: usd("500") });
    expect(command("OPENING_BALANCE", { accountId: CARD_ARS.id, amount: "5" })).toEqual({ ...common, type: "OPENING_BALANCE", accountId: CARD_ARS.id, amount: ars("5") });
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
    ["INCOME", ["accountId", "categoryId", "amount"]],
    ["EXPENSE", ["accountId", "categoryId", "amount"]],
    ["TRANSFER", ["accountId", "toAccountId", "categoryId", "amount"]],
    ["CONVERSION", ["accountId", "toAccountId", "categoryId", "amount", "toAmount"]],
    ["OPENING_BALANCE", ["accountId", "amount", "description"]],
    ["ADJUSTMENT", ["accountId", "amount", "direction", "reason", "description"]],
  ])("%s asks for every required field at once", (type, fields) => {
    expect(Object.keys(problems(type, { description: "" })).sort()).toEqual([...fields].sort());
  });

  it("refuses more decimals than the currency of the account has", () => {
    expect(problems("EXPENSE", { accountId: BANK_ARS.id, categoryId: GROCERIES.id, amount: "1,234" })).toEqual({ amount: "Los importes en ARS tienen como máximo 2 decimales." });
  });

  it("reads a dot as thousands and refuses one that is anything else", () => {
    const spend = { accountId: BANK_ARS.id, categoryId: GROCERIES.id };
    expect(command("EXPENSE", { ...spend, amount: "1.500" })).toMatchObject({ lines: [{ amount: ars("1500") }] });
    expect(problems("EXPENSE", { ...spend, amount: "10.50" })).toEqual({ amount: "El punto solo separa los miles, como en 1.500. Para los decimales use la coma, como en 1.234,50." });
  });

  it("refuses a transfer to the same account or to another currency, and a conversion within one", () => {
    expect(problems("TRANSFER", { accountId: BANK_ARS.id, toAccountId: BANK_ARS.id, amount: "1" })).toHaveProperty("toAccountId");
    expect(problems("TRANSFER", { accountId: BANK_ARS.id, toAccountId: BANK_USD.id, amount: "1" })).toHaveProperty("toAccountId");
    expect(problems("CONVERSION", { accountId: BANK_USD.id, toAccountId: WALLET_USD.id, amount: "1", toAmount: "1" })).toHaveProperty("toAccountId");
  });

});

describe("the rate of a conversion", () => {
  const swap = { accountId: USDC.id, toAccountId: BTC.id, amount: "1.000", toAmount: "0,0125" };

  it("is worked out from the two amounts, pricing one unit of the dearer currency", () => {
    expect(rateLine(values(swap), book)).toBe("1 BTC = 80.000 USDC");
    expect(rateLine(values({ accountId: BANK_USD.id, toAccountId: BANK_EUR.id, amount: "10", toAmount: "9" }), book)).toMatch(/^1 EUR = 1,11111111 USD$/);
  });

  it.each<[string, Partial<OperationValues>]>([
    ["an amount is missing", { toAmount: "" }],
    ["an amount is zero", { amount: "0" }],
    ["an amount cannot be read", { amount: "1,2,3" }],
    ["an account is missing", { toAccountId: null }],
    ["both accounts hold one currency", { accountId: BANK_USD.id, toAccountId: WALLET_USD.id }],
  ])("is not shown while %s", (_why, over) => {
    expect(rateLine(values({ ...swap, ...over }), book)).toBeUndefined();
  });
});

describe("only the category changed", () => {
  const original = { at: AT, description: "Lunch", accountId: BANK_USD.id, categoryId: GROCERIES.id, amount: "1234,5" };
  const open = values(original);
  const changed = (over: Partial<OperationValues>) => onlyCategoryChanged({ ...open, ...over }, original);

  it("is so when another category is all that differs, however the figures are written", () => {
    expect(changed({ categoryId: PHARMACY.id })).toBe(true);
    expect(changed({ categoryId: PHARMACY.id, amount: "1.234,50", description: " Lunch " })).toBe(true);
  });

  it("is not so with the category left as it was", () => {
    expect(changed({})).toBe(false);
  });

  it.each<[string, Partial<OperationValues>]>([
    ["amount", { amount: "1" }],
    ["note", { description: "Dinner" }],
    ["account", { accountId: BANK_ARS.id }],
    ["date", { at: { ...AT, date: "2026-12-22" } }],
    ["time", { at: { ...AT, time: "10:01" } }],
    ["destination", { toAccountId: BANK_EUR.id }],
    ["received amount", { toAmount: "5" }],
    ["direction", { direction: "INCREASE" }],
  ])("is not so when the %s changed too", (_what, over) => {
    expect(changed({ categoryId: PHARMACY.id, ...over })).toBe(false);
  });

  it("is so for a movement that had no category and gets one", () => {
    expect(onlyCategoryChanged(values({ categoryId: GROCERIES.id }), { at: AT, description: "Thing" })).toBe(true);
  });
});

describe("dates", () => {
  const spend = { accountId: BANK_ARS.id, categoryId: GROCERIES.id, amount: "1" };

  it("keeps the exact instant of the original while its minute is left alone", () => {
    const correcting = { ...book, originalAt: "2026-12-23T10:00:42.500Z" };
    expect(command("EXPENSE", spend, correcting).effectiveAt).toBe("2026-12-23T10:00:42.500Z");
    expect(command("EXPENSE", { ...spend, at: { ...AT, time: "10:01" } }, correcting).effectiveAt).toBe("2026-12-23T10:01:00Z");
  });
});
