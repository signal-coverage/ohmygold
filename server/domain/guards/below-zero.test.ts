import { describe, expect, it } from "vitest";
import { accountsGoingBelowZero } from "@/server/domain/guards/below-zero";
import { d } from "@/server/domain/money/decimal";
import { identityRate } from "@/server/domain/rates/rates";
import type { PostedEntry } from "@/server/domain/ledger/types";
import { ARS, LEDGER_ID, at, makeAccounts } from "@/server/domain/testing/fixtures";

const NOW = at("2026-03-10T15:00:00Z");
const accounts = [...makeAccounts().values()];

let seq = 0;
/** An entry moving each account by the given signed amount. The guard does not care whether it balances. */
function entry(date: string, moves: Record<string, string>): PostedEntry {
  const id = `e${++seq}`;
  const effectiveAt = at(`${date}T12:00:00Z`);
  return {
    id,
    ledgerId: LEDGER_ID,
    operationId: `op-${id}`,
    seq,
    effectiveAt,
    kind: "POSTING",
    postings: Object.entries(moves).map(([accountId, amount], i) => ({
      id: `${id}-p${i}`,
      accountId,
      currency: ARS,
      amount: d(amount),
      functionalAmount: d(amount),
      rate: identityRate(effectiveAt),
    })),
  };
}

function check(before: PostedEntry[], added: PostedEntry[]) {
  return accountsGoingBelowZero({ before, after: [...before, ...added], accounts, now: NOW });
}

const bank = (current: string, resulting: string) => ({ accountId: "bank-ars", name: "bank-ars", currency: "ARS", current, resulting });

describe("accountsGoingBelowZero", () => {
  it("lists an asset account that ends below zero and lower than it was", () => {
    expect(check([entry("2026-03-01", { "bank-ars": "1000" })], [entry("2026-03-05", { "bank-ars": "-1500" })])).toEqual([bank("1000", "-500")]);
  });

  it("lists nothing when the balance ends exactly at zero", () => {
    expect(check([entry("2026-03-01", { "bank-ars": "1000" })], [entry("2026-03-05", { "bank-ars": "-1000" })])).toEqual([]);
  });

  it("lists nothing when the balance stays below zero but goes up", () => {
    expect(check([entry("2026-03-01", { "bank-ars": "-500" })], [entry("2026-03-05", { "bank-ars": "200" })])).toEqual([]);
  });

  it("lists nothing when nothing was added, however low the balance already is", () => {
    expect(check([entry("2026-03-01", { "bank-ars": "-500" })], [])).toEqual([]);
  });

  it("never lists a liability or a system account", () => {
    expect(check([], [entry("2026-03-05", { "card-ars": "-20000", "sys-fxclr-ars": "-100" })])).toEqual([]);
  });

  it("lists every account that goes short, once each, by name", () => {
    const before = [entry("2026-03-01", { "wallet-ars": "100", "bank-ars": "500" })];
    const added = [entry("2026-03-05", { "wallet-ars": "-500" }), entry("2026-03-05", { "bank-ars": "-700" })];
    expect(check(before, added)).toEqual([bank("500", "-200"), { accountId: "wallet-ars", name: "wallet-ars", currency: "ARS", current: "100", resulting: "-400" }]);
  });

  it("counts what is dated now itself", () => {
    const added = { ...entry("2026-03-10", { "bank-ars": "-1" }), effectiveAt: NOW };
    expect(check([], [added])).toEqual([bank("0", "-1")]);
  });

  it("does not count, for today, what is dated after now", () => {
    const before = [entry("2026-03-01", { "bank-ars": "1000" }), entry("2026-04-01", { "bank-ars": "-900" })];
    expect(check(before, [entry("2026-03-10", { "bank-ars": "-200" })])).toEqual([]);
  });

  it("looks at the balance as of the date of a new entry dated after now", () => {
    const before = [entry("2026-03-01", { "bank-ars": "1000" }), entry("2026-04-01", { "bank-ars": "-900" })];
    expect(check(before, [entry("2026-04-15", { "bank-ars": "-200" })])).toEqual([bank("100", "-100")]);
  });

  it("looks at now even when the newest entry is in the future", () => {
    // Undoing a scheduled expense (a future entry) while spending today: at 04-01 the account is better off than before.
    const before = [entry("2026-03-01", { "bank-ars": "1000" }), entry("2026-04-01", { "bank-ars": "-1500" })];
    const added = [entry("2026-04-01", { "bank-ars": "1500" }), entry("2026-03-10", { "bank-ars": "-1500" })];
    expect(check(before, added)).toEqual([bank("1000", "-500")]);
  });

  it("gives the figures of the earliest instant that fails", () => {
    const before = [entry("2026-03-01", { "bank-ars": "100" })];
    const added = [entry("2026-05-01", { "bank-ars": "-500" }), entry("2026-04-01", { "bank-ars": "-200" })];
    expect(check(before, added)).toEqual([bank("100", "-100")]);
  });

  it("does not ask about a dip between two dates before now", () => {
    const before = [entry("2026-03-01", { "bank-ars": "100" }), entry("2026-03-08", { "bank-ars": "1000" })];
    expect(check(before, [entry("2026-03-05", { "bank-ars": "-500" })])).toEqual([]);
  });
});
