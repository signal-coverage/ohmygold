import { describe, expect, it } from "vitest";
import { accountOptions, categoriesOf, holdingAccounts } from "@/lib/accounts/options";
import { ACCOUNTS, BANK_ARS, BANK_USD, FEES, FOOD, INTEREST, SALARY, TAXES, account } from "@/lib/testing/accounts";
import { SYSTEM_KEYS } from "@/server/application/system-keys";

const names = (list: { name: string }[]) => list.map((a) => a.name);

describe("account pickers", () => {
  it("offers only open accounts of the user as places that hold money", () => {
    const closed = account(40, { name: "Old", kind: "ASSET", currency: "ARS", status: "CLOSED" });
    expect(names(holdingAccounts([...ACCOUNTS, closed], ["ASSET"]))).toEqual(["Bank", "Cash", "Dollars", "Wallet", "Euros"]);
    expect(names(holdingAccounts(ACCOUNTS, ["ASSET", "LIABILITY"]))).toContain("Card");
  });

  it("offers fees, taxes and interest as categories but no bookkeeping account", () => {
    expect(categoriesOf(ACCOUNTS, "EXPENSE")).toEqual([FOOD, FEES, TAXES]);
    expect(categoriesOf(ACCOUNTS, "INCOME")).toEqual([SALARY, INTEREST]);
  });

  it("uses the keys the server gives those accounts", () => {
    expect([FEES.systemKey, TAXES.systemKey, INTEREST.systemKey]).toEqual([SYSTEM_KEYS.fees, SYSTEM_KEYS.taxes, SYSTEM_KEYS.interestIncome]);
  });

  it("labels an account with its parents and its currency", () => {
    const child = account(41, { name: "Savings", kind: "ASSET", currency: "ARS", parentId: BANK_ARS.id });
    expect(accountOptions([child, BANK_USD, FOOD], [...ACCOUNTS, child]).map((o) => o.label)).toEqual(["Bank / Savings (ARS)", "Dollars (USD)", "Food"]);
  });
});
