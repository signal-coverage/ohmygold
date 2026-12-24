import { describe, expect, it } from "vitest";
import { ForbiddenError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { addExchangeRate } from "@/server/application/use-cases/add-exchange-rate";
import { advanceLockedThrough } from "@/server/application/use-cases/advance-locked-through";
import { archiveLedger } from "@/server/application/use-cases/archive-ledger";
import { closeAccount } from "@/server/application/use-cases/close-account";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { createAccount } from "@/server/application/use-cases/create-account";
import { declareBalanceAssertion } from "@/server/application/use-cases/declare-balance-assertion";
import { reopenAccount } from "@/server/application/use-cases/reopen-account";
import { reopenPeriod } from "@/server/application/use-cases/reopen-period";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { LedgerArchivedError } from "@/server/domain";

async function setup() {
  const base = await setupPostingWorld();
  const archive = (actor = OWNER) => archiveLedger(base.world.deps, { ledgerId: base.ledgerId, actor });
  return { ...base, archive };
}

describe("archiveLedger", () => {
  it("archives the ledger and writes one LEDGER_ARCHIVED audit row", async () => {
    const { archive, run } = await setup();
    const before = (await run("read", (tx) => tx.audit.all())).length;
    await archive();
    expect((await run("read", (tx) => tx.ledgers.get()))?.status).toBe("ARCHIVED");
    const audit = await run("read", (tx) => tx.audit.all());
    expect(audit).toHaveLength(before + 1);
    expect(audit.at(-1)).toMatchObject({ action: "LEDGER_ARCHIVED", entityType: "ledger", actorId: OWNER.userId });
    expect(audit.at(-1)?.before).toEqual({ status: "ACTIVE" });
    expect(audit.at(-1)?.after).toEqual({ status: "ARCHIVED" });
  });

  it("is OWNER only", async () => {
    const { archive, run } = await setup();
    await run("write", async (tx) => {
      await tx.members.add("editor", "EDITOR");
      await tx.members.add("viewer", "VIEWER");
    });
    await expect(archive({ userId: "editor" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(archive({ userId: "viewer" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await run("read", (tx) => tx.ledgers.get()))?.status).toBe("ACTIVE");
  });

  it("is a no-op when the ledger is already archived", async () => {
    const { archive, run } = await setup();
    await archive();
    const before = (await run("read", (tx) => tx.audit.all())).length;
    await archive();
    expect((await run("read", (tx) => tx.audit.all())).length).toBe(before);
  });

  it("makes every write use case throw LedgerArchivedError, writing nothing, while reads keep working", async () => {
    const { archive, post, commands, run, ledgerId, ids, world } = await setup();
    await post(commands.opening({ amount: { currency: "ARS", amount: "500" } }));
    const original = await post(commands.expenseArs("10"));
    await archive();

    const deps = world.deps;
    const base = { ledgerId, actor: OWNER };
    const attempts: Array<[string, () => Promise<unknown>]> = [
      ["postOperation", () => post(commands.opening())],
      ["reverseOperation", () => reverseOperation(deps, { ...base, operationId: original.operationId, idempotencyKey: "k", reason: "r" })],
      ["correctOperation", () => correctOperation(deps, { ...base, operationId: original.operationId, reason: "r", replacement: commands.expenseArs("11") })],
      ["createAccount", () => createAccount(deps, { ...base, kind: "ASSET", name: "New", subtype: "X", currency: "ARS", openedAt: "2026-03-01" })],
      ["closeAccount", () => closeAccount(deps, { ...base, accountId: ids.savings })],
      ["reopenAccount", () => reopenAccount(deps, { ...base, accountId: ids.savings })],
      ["addExchangeRate", () => addExchangeRate(deps, { ...base, base: "BTC", quote: "ARS", rate: "1", effectiveAt: new Date("2026-03-09T00:00:00.000Z"), source: "MANUAL", sourceType: "MANUAL" })],
      ["advanceLockedThrough", () => advanceLockedThrough(deps, { ...base, date: "2026-03-05" })],
      ["reopenPeriod", () => reopenPeriod(deps, { ...base, date: "2026-03-01", reason: "r" })],
      ["declareBalanceAssertion", () => declareBalanceAssertion(deps, { ...base, accountId: ids.cash, asOf: new Date("2026-03-10T00:00:00.000Z"), nativeAmount: "490" })],
    ];
    const snapshot = () => run("read", async (tx) => ({ audit: (await tx.audit.all()).length, entries: (await tx.entries.all()).length, accounts: (await tx.accounts.all()).length, ledger: await tx.ledgers.get() }));
    const before = await snapshot();
    for (const [name, attempt] of attempts) {
      await expect(attempt(), name).rejects.toBeInstanceOf(LedgerArchivedError);
    }
    expect(await snapshot()).toEqual(before);

    // reads still work
    expect((await run("read", (tx) => tx.entries.all())).length).toBe(before.entries);
    expect((await run("read", (tx) => tx.accounts.all())).length).toBe(before.accounts);
  });
});
