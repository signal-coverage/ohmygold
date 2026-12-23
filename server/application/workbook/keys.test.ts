import { describe, expect, it } from "vitest";
import { parsePostCommand } from "@/server/application/commands";
import { assignKeys, localKey, mapAccountRefs } from "@/server/application/workbook/keys";

const common = { idempotencyKey: "k", effectiveAt: "2026-03-10T12:00:00.000Z", description: "x" };
const ars = (amount: string) => ({ currency: "ARS", amount });

describe("localKey", () => {
  it("joins the prefix the file shows and the number", () => {
    expect([localKey("ACC", 1), localKey("CAT", 2), localKey("RATE", 3), localKey("OP", 12)]).toEqual(["CTA-1", "CAT-2", "TC-3", "OP-12"]);
  });
});

describe("assignKeys", () => {
  it("numbers the ids from 1 in the order given", () => {
    expect([...assignKeys("RATE", ["b", "a"])]).toEqual([
      ["b", "TC-1"],
      ["a", "TC-2"],
    ]);
  });
});

describe("mapAccountRefs", () => {
  const upper = (id: string) => id.toUpperCase();

  it.each([
    [{ ...common, type: "OPENING_BALANCE", accountId: "a", amount: ars("1") }, { accountId: "A" }],
    [{ ...common, type: "ADJUSTMENT", accountId: "a", direction: "INCREASE", amount: ars("1"), reason: "r" }, { accountId: "A" }],
    [
      { ...common, type: "INCOME", assetAccountId: "a", incomeLines: [{ accountId: "b", amount: ars("2") }], deductionLines: [{ accountId: "c", amount: ars("1") }] },
      { assetAccountId: "A", incomeLines: [{ accountId: "B", amount: ars("2") }], deductionLines: [{ accountId: "C", amount: ars("1") }] },
    ],
    [{ ...common, type: "EXPENSE", assetAccountId: "a", lines: [{ accountId: "b", amount: ars("2") }] }, { assetAccountId: "A", lines: [{ accountId: "B", amount: ars("2") }] }],
    [
      { ...common, type: "TRANSFER", fromAccountId: "a", toAccountId: "b", amount: ars("2"), fee: { amount: ars("1"), expenseAccountId: "c" } },
      { fromAccountId: "A", toAccountId: "B", fee: { amount: ars("1"), expenseAccountId: "C" } },
    ],
    [
      { ...common, type: "CONVERSION", fromAccountId: "a", toAccountId: "b", from: ars("2"), to: { currency: "USD", amount: "1" }, fee: { amount: ars("1"), expenseAccountId: "c" } },
      { fromAccountId: "A", toAccountId: "B", fee: { amount: ars("1"), expenseAccountId: "C" } },
    ],
  ])("maps every account of a command and nothing else (%#)", (input, expected) => {
    const command = parsePostCommand(input);
    expect(mapAccountRefs(command, upper)).toEqual({ ...command, ...expected });
  });

  it("adds no optional part the command does not have", () => {
    const mapped = mapAccountRefs(parsePostCommand({ ...common, type: "TRANSFER", fromAccountId: "a", toAccountId: "b", amount: ars("2") }), upper);
    expect("fee" in mapped).toBe(false);
  });
});
