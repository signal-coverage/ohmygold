import { describe, expect, it } from "vitest";
import { ownerOnlyReason, toCurrentLedger } from "@/lib/ledger/access";
import { overview } from "@/lib/testing/ledgers";

describe("ownerOnlyReason", () => {
  const reason = (over: Parameters<typeof overview>[0]) => ownerOnlyReason(toCurrentLedger(overview(over)), "archive a ledger");

  it("lets only the owner of an active ledger through, and says why to the rest", () => {
    expect(reason({ role: "OWNER" })).toBeUndefined();
    expect(reason({ role: "EDITOR" })).toBe("Only an owner can archive a ledger.");
    expect(reason({ role: "VIEWER" })).toMatch(/viewer/i);
    expect(reason({ role: "OWNER", ledger: { status: "ARCHIVED" } })).toMatch(/archived/i);
  });
});

describe("toCurrentLedger", () => {
  it.each(["OWNER", "EDITOR"] as const)("lets an %s write to an active ledger", (role) => {
    const current = toCurrentLedger(overview({ role }));
    expect(current).toMatchObject({ role, isArchived: false, canWrite: true });
    expect(current.readOnlyReason).toBeUndefined();
  });

  it("never lets a VIEWER write, and says why", () => {
    const current = toCurrentLedger(overview({ role: "VIEWER" }));
    expect(current.canWrite).toBe(false);
    expect(current.readOnlyReason).toMatch(/viewer/i);
  });

  it("makes an archived ledger read-only even for its owner, and says why", () => {
    const current = toCurrentLedger(overview({ role: "OWNER", ledger: { status: "ARCHIVED" } }));
    expect(current).toMatchObject({ isArchived: true, canWrite: false });
    expect(current.readOnlyReason).toMatch(/archived/i);
  });
});
