import { describe, expect, it } from "vitest";
import { accountGroups, type AccountNode } from "@/lib/accounts/tree";
import { BANK_ARS, SALARY, account, uuid } from "@/lib/testing/accounts";

const savings = account(10, { name: "Savings", kind: "ASSET", currency: "ARS", parentId: BANK_ARS.id });
const goal = account(11, { name: "Trip", kind: "ASSET", currency: "ARS", parentId: savings.id });
const outline = (nodes: AccountNode[], depth = 0): string[] => nodes.flatMap((n) => [`${"-".repeat(depth)}${n.account.name}`, ...outline(n.children, depth + 1)]);

describe("accountGroups", () => {
  it("groups by kind in a fixed order, leaves empty kinds out and nests children", () => {
    const groups = accountGroups([SALARY, goal, savings, BANK_ARS], { showClosed: false });
    expect(groups.map((g) => g.kind)).toEqual(["ASSET", "INCOME"]);
    expect(outline(groups[0]!.nodes)).toEqual(["Bank", "-Savings", "--Trip"]);
  });

  it("hides closed accounts, except one that still holds an open child in place", () => {
    const closedParent = { ...BANK_ARS, status: "CLOSED" as const };
    const closedLeaf = account(12, { name: "Old", kind: "ASSET", currency: "ARS", status: "CLOSED" });
    const list = [closedParent, savings, closedLeaf];
    expect(outline(accountGroups(list, { showClosed: false })[0]!.nodes)).toEqual(["Bank", "-Savings"]);
    expect(outline(accountGroups(list, { showClosed: true })[0]!.nodes)).toEqual(["Bank", "-Savings", "Old"]);
  });

  it("never loses an account whose parent is missing", () => {
    const orphan = account(13, { name: "Orphan", kind: "ASSET", currency: "ARS", parentId: uuid(99) });
    expect(outline(accountGroups([orphan], { showClosed: false })[0]!.nodes)).toEqual(["Orphan"]);
  });
});
