import { describe, expect, it } from "vitest";
import { accountStatement } from "@/server/domain/reports/statement";
import { acct, entry } from "@/server/domain/reports/fixtures";

const bank = acct("bank", "ASSET", { currency: "ARS" });
const operations = new Map([
  ["op-e1", { description: "Salary", type: "INCOME" }],
  ["op-e2", { description: "Lunch", type: "EXPENSE" }],
  ["op-e3", { description: "Reversal of Lunch", type: "REVERSAL" }],
  ["op-e4", { description: "Split", type: "ADJUSTMENT" }],
]);

const e1 = entry({ id: "e1", seq: 1, at: "2026-02-10T15:00:00Z", lines: [["bank", "ARS", "1000", "1000"], ["salary", "ARS", "-1000", "-1000"]] });
const e2 = entry({ id: "e2", seq: 2, at: "2026-03-05T15:00:00Z", lines: [["food", "ARS", "300", "300"], ["bank", "ARS", "-300", "-300"]] });
const e3 = entry({ id: "e3", seq: 3, at: "2026-03-06T15:00:00Z", kind: "REVERSAL", reverses: "e2", lines: [["food", "ARS", "-300", "-300"], ["bank", "ARS", "300", "300"]] });

describe("accountStatement", () => {
  it("lists lines in seq order with the running balance after each", () => {
    const s = accountStatement({ entries: [e3, e1, e2], operations, account: bank });
    expect(s).toMatchObject({ accountId: "bank", currency: "ARS", opening: "0", closing: "1000" });
    expect(s.lines.map((l) => [l.seq, l.date, l.kind, l.description, l.type, l.amount, l.running])).toEqual([
      [1, "2026-02-10", "POSTING", "Salary", "INCOME", "1000", "1000"],
      [2, "2026-03-05", "POSTING", "Lunch", "EXPENSE", "-300", "700"],
      [3, "2026-03-06", "REVERSAL", "Reversal of Lunch", "REVERSAL", "300", "1000"],
    ]);
    expect(s.lines[1]).toMatchObject({ entryId: "e2", operationId: "op-e2" });
  });

  it("runs a foreign account in its own currency only", () => {
    const dollars = acct("dollars", "ASSET", { currency: "USD" });
    const s = accountStatement({
      account: dollars,
      operations,
      from: "2026-03-01",
      entries: [
        entry({ id: "u1", seq: 1, at: "2026-02-01T15:00:00Z", lines: [["dollars", "USD", "1000", "1250000"], ["opening", "USD", "-1000", "-1250000"]] }),
        entry({ id: "u2", seq: 2, at: "2026-03-02T15:00:00Z", lines: [["food", "USD", "250", "312500"], ["dollars", "USD", "-250", "-312500"]] }),
        entry({ id: "u3", seq: 3, at: "2026-03-03T15:00:00Z", lines: [["dollars", "USD", "100", "125000"], ["salary", "USD", "-100", "-125000"]] }),
      ],
    });
    expect(s).toStrictEqual({
      accountId: "dollars",
      currency: "USD",
      opening: "1000",
      lines: [
        { date: "2026-03-02", entryId: "u2", operationId: "op-u2", seq: 2, kind: "POSTING", description: "", type: "", amount: "-250", running: "750" },
        { date: "2026-03-03", entryId: "u3", operationId: "op-u3", seq: 3, kind: "POSTING", description: "", type: "", amount: "100", running: "850" },
      ],
      closing: "850",
    });
  });

  it("carries entries before `from` into the opening balance", () => {
    const s = accountStatement({ entries: [e1, e2, e3], operations, account: bank, from: "2026-03-01" });
    expect(s.opening).toBe("1000");
    expect(s.lines.map((l) => l.seq)).toEqual([2, 3]);
    expect(s.closing).toBe("1000");
  });

  it("keeps a backdated entry recorded later in the opening balance", () => {
    const backdated = entry({ id: "e6", seq: 6, at: "2026-02-20T15:00:00Z", lines: [["bank", "ARS", "50", "50"], ["salary", "ARS", "-50", "-50"]] });
    const s = accountStatement({ entries: [e1, e2, backdated], operations, account: bank, from: "2026-03-01" });
    expect(s.opening).toBe("1050");
    expect(s.lines.map((l) => l.running)).toEqual(["750"]);
  });

  it("stops at `to`", () => {
    const s = accountStatement({ entries: [e1, e2, e3], operations, account: bank, to: "2026-03-05" });
    expect(s.lines.map((l) => l.seq)).toEqual([1, 2]);
    expect(s.closing).toBe("700");
  });

  it("lists every posting of one entry on the account, in posting order", () => {
    const split = entry({ id: "e4", seq: 4, at: "2026-03-07T15:00:00Z", lines: [["bank", "ARS", "-10", "-10"], ["food", "ARS", "30", "30"], ["bank", "ARS", "-20", "-20"]] });
    const s = accountStatement({ entries: [split], operations, account: bank });
    expect(s.lines.map((l) => [l.amount, l.running])).toEqual([["-10", "-10"], ["-20", "-30"]]);
  });

  it("falls back to empty text when the operation is unknown", () => {
    const s = accountStatement({ entries: [e1], operations: new Map(), account: bank });
    expect(s.lines[0]).toMatchObject({ description: "", type: "" });
  });

  it("keeps the day of an entry typed at 22:00", () => {
    const late = entry({ id: "e5", seq: 5, at: "2026-02-28T22:00:00Z", lines: [["bank", "ARS", "5", "5"], ["salary", "ARS", "-5", "-5"]] });
    expect(accountStatement({ entries: [late], operations, account: bank }).lines[0]?.date).toBe("2026-02-28");
  });
});
