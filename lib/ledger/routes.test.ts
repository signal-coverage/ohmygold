import { describe, expect, it } from "vitest";
import { addRatePath, isCurrentPath, ledgerPath, switchLedgerPath } from "@/lib/ledger/routes";

describe("ledger routes", () => {
  it("builds paths under a ledger", () => {
    expect(ledgerPath("a")).toBe("/l/a");
    expect(ledgerPath("a", "/reports/net-worth")).toBe("/l/a/reports/net-worth");
  });

  it("opens the rates page on a new rate, filled in as far as it is known", () => {
    expect(addRatePath("a", { base: "USD", quote: "ARS" })).toBe("/l/a/rates?base=USD&quote=ARS");
    expect(addRatePath("a", { base: "USD", quote: "ARS", at: "2026-12-01T12:00:00Z" })).toBe("/l/a/rates?base=USD&quote=ARS&at=2026-12-01T12%3A00%3A00Z");
  });

  it("keeps the section when switching ledger", () => {
    expect(switchLedgerPath("/l/a/journal", "b")).toBe("/l/b/journal");
    expect(switchLedgerPath("/l/a", "b")).toBe("/l/b");
  });

  it("opens the dashboard when switching from a page outside any ledger", () => {
    expect(switchLedgerPath("/ledgers/new", "b")).toBe("/l/b");
  });

  it("marks a section current on its own page and below it, but never a mere prefix or the dashboard's children", () => {
    expect(isCurrentPath("/l/a/journal", "/l/a/journal")).toBe(true);
    expect(isCurrentPath("/l/a/accounts/123", "/l/a/accounts")).toBe(true);
    expect(isCurrentPath("/l/a/accounts-archive", "/l/a/accounts")).toBe(false);
    expect(isCurrentPath("/l/a/journal", "/l/a")).toBe(false);
    expect(isCurrentPath("/l/a", "/l/a")).toBe(true);
  });
});
