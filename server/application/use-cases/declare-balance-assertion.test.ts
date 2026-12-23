import { describe, expect, it } from "vitest";
import { AccountNotFoundError, ForbiddenError, ValidationError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { declareBalanceAssertion } from "@/server/application/use-cases/declare-balance-assertion";
import { LedgerArchivedError } from "@/server/domain";

const MARCH = new Date("2026-03-31T23:59:59.000Z");

async function setup() {
  const base = await setupPostingWorld();
  const declare = (over: Record<string, unknown> = {}, actor = OWNER) =>
    declareBalanceAssertion(base.world.deps, { ledgerId: base.ledgerId, actor, accountId: base.ids.cash, asOf: MARCH, nativeAmount: "1500.50", ...over } as Parameters<typeof declareBalanceAssertion>[1]);
  const assertions = () => base.run("read", (tx) => tx.assertions.all());
  return { ...base, declare, assertions };
}

describe("declareBalanceAssertion", () => {
  it("records what the user says the account held, with its evidence, and audits it", async () => {
    const { declare, assertions, run, ids } = await setup();
    const before = (await run("read", (tx) => tx.audit.all())).length;
    await declare({ evidenceRef: "statement-march.pdf" });
    const [assertion] = await assertions();
    expect(assertion).toMatchObject({ accountId: ids.cash, evidenceRef: "statement-march.pdf" });
    expect(assertion?.asOf.toISOString()).toBe(MARCH.toISOString());
    expect(assertion?.nativeAmount.toFixed()).toBe("1500.5");
    const audit = await run("read", (tx) => tx.audit.all());
    expect(audit).toHaveLength(before + 1);
    expect(audit.at(-1)).toMatchObject({ action: "BALANCE_ASSERTION_DECLARED", entityType: "account", entityId: ids.cash, actorId: OWNER.userId });
    expect(audit.at(-1)?.after).toMatchObject({ nativeAmount: "1500.5", asOf: MARCH.toISOString(), evidenceRef: "statement-march.pdf" });
  });

  it("keeps one assertion per account and instant: declaring again replaces the amount", async () => {
    const { declare, assertions, run } = await setup();
    await declare({ evidenceRef: "first.pdf" });
    await declare({ nativeAmount: "1600" });
    await declare({ asOf: new Date("2026-04-30T23:59:59.000Z"), nativeAmount: "7" });
    const all = await assertions();
    expect(all).toHaveLength(2);
    const march = all.find((a) => a.asOf.getTime() === MARCH.getTime());
    expect(march?.nativeAmount.toFixed()).toBe("1600");
    expect(march?.evidenceRef).toBeUndefined();
    expect((await run("read", (tx) => tx.audit.all())).filter((r) => r.action === "BALANCE_ASSERTION_DECLARED")).toHaveLength(3);
  });

  it("respects the account currency's scale", async () => {
    const { declare, assertions, ids } = await setup();
    await expect(declare({ nativeAmount: "10.001" })).rejects.toBeInstanceOf(ValidationError); // ARS has 2 decimals
    await expect(declare({ accountId: ids.bank, nativeAmount: "10.0000001" })).rejects.toBeInstanceOf(ValidationError); // USDC has 6
    await expect(declare({ accountId: ids.bank, nativeAmount: "10.000001" })).resolves.toBeUndefined();
    expect(await assertions()).toHaveLength(1);
  });

  it("quotes a refused figure with a decimal comma", async () => {
    const { declare } = await setup();
    await expect(declare({ nativeAmount: "1500.125" })).rejects.toThrow("ARS admite 2 decimales y se recibió 1.500,125");
  });

  it("accepts a zero or negative balance (a liability, an overdraft)", async () => {
    const { declare } = await setup();
    await expect(declare({ nativeAmount: "0" })).resolves.toBeUndefined();
    await expect(declare({ asOf: new Date("2026-02-28T23:59:59.000Z"), nativeAmount: "-120.5" })).resolves.toBeUndefined();
  });

  it.each([
    ["scientific notation", { nativeAmount: "1e3" }],
    ["text", { nativeAmount: "lots" }],
    ["an empty amount", { nativeAmount: "" }],
    ["an invalid date", { asOf: new Date("nope") }],
    ["a blank evidence reference", { evidenceRef: "  " }],
  ])("rejects %s", async (_label, over) => {
    const { declare, assertions } = await setup();
    await expect(declare(over)).rejects.toBeInstanceOf(ValidationError);
    expect(await assertions()).toEqual([]);
  });

  it("only applies to accounts that hold a currency, and to accounts that exist", async () => {
    const { declare, ids } = await setup();
    await expect(declare({ accountId: ids.food })).rejects.toBeInstanceOf(ValidationError);
    await expect(declare({ accountId: "00000000-0000-4000-8000-000000000000" })).rejects.toBeInstanceOf(AccountNotFoundError);
  });

  it("forbids a VIEWER and refuses an archived ledger", async () => {
    const { declare, run } = await setup();
    await run("write", (tx) => tx.members.add("viewer", "VIEWER"));
    await expect(declare({}, { userId: "viewer" })).rejects.toBeInstanceOf(ForbiddenError);
    await run("write", (tx) => tx.ledgers.update({ status: "ARCHIVED" }));
    await expect(declare()).rejects.toBeInstanceOf(LedgerArchivedError);
  });

  it("an identical second declaration writes no audit row, a changed amount or evidence still does (R15)", async () => {
    const { declare, run } = await setup();
    await declare({ evidenceRef: "march.pdf" });
    const audit = async () => (await run("read", (tx) => tx.audit.all())).length;
    const once = await audit();
    await declare({ evidenceRef: "march.pdf" });
    expect(await audit()).toBe(once);
    await declare({ evidenceRef: "march-v2.pdf" });
    expect(await audit()).toBe(once + 1);
    await declare({ evidenceRef: "march-v2.pdf", nativeAmount: "1600" });
    expect(await audit()).toBe(once + 2);
    await declare({ evidenceRef: "march-v2.pdf", nativeAmount: "1600.00" });
    expect(await audit()).toBe(once + 2);
  });
});
