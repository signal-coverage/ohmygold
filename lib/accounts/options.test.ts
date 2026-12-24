import { describe, expect, it } from "vitest";
import { accountOptions, categoriesOf, holdingAccounts } from "@/lib/accounts/options";
import { ACCOUNTS, BANK_ARS, BANK_USD, FOOD, SALARY, account } from "@/lib/testing/accounts";

const names = (list: { name: string }[]) => list.map((a) => a.name);

describe("account pickers", () => {
  it("offers only open accounts of the user as places that hold money", () => {
    const closed = account(40, { name: "Old", kind: "ASSET", currency: "ARS", status: "CLOSED" });
    expect(names(holdingAccounts([...ACCOUNTS, closed], ["ASSET"]))).toEqual(["Bank", "Cash", "Dollars", "Wallet", "Euros"]);
    expect(names(holdingAccounts(ACCOUNTS, ["ASSET", "LIABILITY"]))).toContain("Card");
  });

  it("offers no system account as a category", () => {
    expect(categoriesOf(ACCOUNTS, "EXPENSE")).toEqual([FOOD]);
    expect(categoriesOf(ACCOUNTS, "INCOME")).toEqual([SALARY]);
  });

  it("labels an account with its parents and its currency", () => {
    const child = account(41, { name: "Savings", kind: "ASSET", currency: "ARS", parentId: BANK_ARS.id });
    expect(accountOptions([child, BANK_USD, FOOD], [...ACCOUNTS, child]).map((o) => o.label)).toEqual(["Bank / Savings (ARS)", "Dollars (USD)", "Food"]);
  });
});
