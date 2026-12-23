import { describe, expect, it } from "vitest";
import { accountStatement } from "@/server/domain/reports/statement";
import { acct, entry } from "@/server/domain/reports/fixtures";

const TZ = "America/Argentina/Buenos_Aires";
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
    const s = accountStatement({ entries: [e3, e1, e2], operations, account: bank, timezone: TZ });
    expect(s).toMatchObject({ accountId: "bank", currency: "ARS", opening: { native: "0", functional: "0" }, closing: { native: "1000", functional: "1000" } });
    expect(s.lines.map((l) => [l.seq, l.date, l.kind, l.description, l.type, l.native, l.runningNative])).toEqual([
      [1, "2026-02-10", "POSTING", "Salary", "INCOME", "1000", "1000"],
      [2, "2026-03-05", "POSTING", "Lunch", "EXPENSE", "-300", "700"],
      [3, "2026-03-06", "REVERSAL", "Reversal of Lunch", "REVERSAL", "300", "1000"],
    ]);
    expect(s.lines[1]).toMatchObject({ entryId: "e2", operationId: "op-e2", functional: "-300", runningFunctional: "700" });
  });

  it("carries entries before `from` into the opening balance", () => {
    const s = accountStatement({ entries: [e1, e2, e3], operations, account: bank, from: "2026-03-01", timezone: TZ });
    expect(s.opening).toEqual({ native: "1000", functional: "1000" });
    expect(s.lines.map((l) => l.seq)).toEqual([2, 3]);
    expect(s.closing.native).toBe("1000");
  });

  it("keeps a backdated entry recorded later in the opening balance", () => {
    const backdated = entry({ id: "e6", seq: 6, at: "2026-02-20T15:00:00Z", lines: [["bank", "ARS", "50", "50"], ["salary", "ARS", "-50", "-50"]] });
    const s = accountStatement({ entries: [e1, e2, backdated], operations, account: bank, from: "2026-03-01", timezone: TZ });
    expect(s.opening.native).toBe("1050");
    expect(s.lines.map((l) => l.runningNative)).toEqual(["750"]);
  });

  it("stops at `to`", () => {
    const s = accountStatement({ entries: [e1, e2, e3], operations, account: bank, to: "2026-03-05", timezone: TZ });
    expect(s.lines.map((l) => l.seq)).toEqual([1, 2]);
    expect(s.closing.native).toBe("700");
  });

  it("lists every posting of one entry on the account, in posting order", () => {
    const split = entry({ id: "e4", seq: 4, at: "2026-03-07T15:00:00Z", lines: [["bank", "ARS", "-10", "-10"], ["food", "ARS", "30", "30"], ["bank", "ARS", "-20", "-20"]] });
    const s = accountStatement({ entries: [split], operations, account: bank, timezone: TZ });
    expect(s.lines.map((l) => [l.native, l.runningNative])).toEqual([["-10", "-10"], ["-20", "-30"]]);
  });

  it("falls back to empty text when the operation is unknown", () => {
    const s = accountStatement({ entries: [e1], operations: new Map(), account: bank, timezone: TZ });
    expect(s.lines[0]).toMatchObject({ description: "", type: "" });
  });

  it("buckets the date in the ledger timezone", () => {
    const late = entry({ id: "e5", seq: 5, at: "2026-03-01T01:00:00Z", lines: [["bank", "ARS", "5", "5"], ["salary", "ARS", "-5", "-5"]] });
    expect(accountStatement({ entries: [late], operations, account: bank, timezone: TZ }).lines[0]?.date).toBe("2026-02-28");
  });
});
