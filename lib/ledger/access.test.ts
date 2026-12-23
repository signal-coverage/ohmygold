import { describe, expect, it } from "vitest";
import { ownerOnlyReason, toCurrentLedger } from "@/lib/ledger/access";
import { overview } from "@/lib/testing/ledgers";

describe("ownerOnlyReason", () => {
  const reason = (over: Parameters<typeof overview>[0]) => ownerOnlyReason(toCurrentLedger(overview(over)), "archivar un libro");

  it("lets only the owner of an active ledger through, and says why to the rest", () => {
    expect(reason({ role: "OWNER" })).toBeUndefined();
    expect(reason({ role: "EDITOR" })).toBe("Solo un propietario puede archivar un libro.");
    expect(reason({ role: "VIEWER" })).toMatch(/lector/i);
    expect(reason({ role: "OWNER", ledger: { status: "ARCHIVED" } })).toMatch(/archivado/i);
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
    expect(current.readOnlyReason).toMatch(/lector/i);
  });

  it("makes an archived ledger read-only even for its owner, and says why", () => {
    const current = toCurrentLedger(overview({ role: "OWNER", ledger: { status: "ARCHIVED" } }));
    expect(current).toMatchObject({ isArchived: true, canWrite: false });
    expect(current.readOnlyReason).toMatch(/archivado/i);
  });
});
