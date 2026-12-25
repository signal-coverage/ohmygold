import { describe, expect, it } from "vitest";
import { accountOptions, holdingAccounts, isBookkeeping } from "@/lib/accounts/options";
import { ACCOUNTS, BANK_ARS, BANK_USD, FOOD, account } from "@/lib/testing/accounts";

const names = (list: { name: string }[]) => list.map((a) => a.name);

describe("account pickers", () => {
  it("offers only open accounts of the user as places that hold money", () => {
    const closed = account(40, { name: "Old", kind: "ASSET", currency: "ARS", status: "CLOSED" });
    expect(names(holdingAccounts([...ACCOUNTS, closed], ["ASSET"]))).toEqual(["Bank", "Cash", "Dollars", "Wallet", "Euros"]);
    expect(names(holdingAccounts(ACCOUNTS, ["ASSET", "LIABILITY"]))).toContain("Card");
  });

  it("keeps every system account to the books, but the two that take spending and income", () => {
    expect(names(ACCOUNTS.filter((a) => a.isSystem && !isBookkeeping(a)))).toEqual(["Gastos", "Ingresos"]);
    expect(ACCOUNTS.filter((a) => !a.isSystem && isBookkeeping(a))).toEqual([]);
  });

  it("labels an account with its parents and its currency", () => {
    const child = account(41, { name: "Savings", kind: "ASSET", currency: "ARS", parentId: BANK_ARS.id });
    expect(accountOptions([child, BANK_USD, FOOD], [...ACCOUNTS, child]).map((o) => o.label)).toEqual(["Bank / Savings (ARS)", "Dollars (USD)", "Food"]);
  });
});
