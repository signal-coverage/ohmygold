import { describe, expect, it } from "vitest";
import { AccountNotFoundError, ForbiddenError, ValidationError } from "@/server/application/errors";
import { OWNER, newEntry, newOperation } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { closeAccount } from "@/server/application/use-cases/close-account";
import { reopenAccount } from "@/server/application/use-cases/reopen-account";
import { AccountClosedError, LedgerArchivedError } from "@/server/domain";

async function setup() {
  const base = await setupPostingWorld();
  const deps = base.world.deps;
  const close = (accountId: string, actor = OWNER) => closeAccount(deps, { ledgerId: base.ledgerId, actor, accountId });
  const reopen = (accountId: string, actor = OWNER) => reopenAccount(deps, { ledgerId: base.ledgerId, actor, accountId });
  const statusOf = async (accountId: string) => (await base.run("read", (tx) => tx.accounts.all())).find((a) => a.id === accountId)?.status;
  return { ...base, close, reopen, statusOf };
}

describe("closeAccount", () => {
  it("closes an account with no balance and writes one ACCOUNT_CLOSED audit row", async () => {
    const { close, run, ids, statusOf } = await setup();
    const before = (await run("read", (tx) => tx.audit.all())).length;
    await close(ids.savings);
    expect(await statusOf(ids.savings)).toBe("CLOSED");
    const audit = await run("read", (tx) => tx.audit.all());
    expect(audit).toHaveLength(before + 1);
    expect(audit.at(-1)).toMatchObject({ action: "ACCOUNT_CLOSED", entityType: "account", entityId: ids.savings, actorId: OWNER.userId });
  });

  it("refuses a balance-sheet account that still holds money, and a system account", async () => {
    const { close, post, commands, ids, run, statusOf } = await setup();
    await post(commands.opening({ amount: { currency: "ARS", amount: "100" } }));
    await expect(close(ids.cash)).rejects.toBeInstanceOf(ValidationError);
    expect(await statusOf(ids.cash)).toBe("OPEN");
    const system = (await run("read", (tx) => tx.accounts.all())).find((a) => a.isSystem)!;
    await expect(close(system.id)).rejects.toBeInstanceOf(ValidationError);
  });

  it("says what the account still holds with a decimal comma", async () => {
    const { close, post, commands, ids } = await setup();
    await post(commands.opening({ amount: { currency: "ARS", amount: "1500.5" } }));
    await expect(close(ids.cash)).rejects.toThrow("la cuenta todavía tiene 1.500,5 ARS (1.500,5 en la moneda funcional)");
  });

  it("allows closing once the balance is back to zero", async () => {
    const { close, post, commands, ids, statusOf } = await setup();
    await post(commands.opening({ amount: { currency: "ARS", amount: "100" } }));
    await post(commands.expenseArs("100"));
    await close(ids.cash);
    expect(await statusOf(ids.cash)).toBe("CLOSED");
  });

  it("refuses an account whose lots are still open even when its balance reads zero", async () => {
    const { close, post, commands, ids, run, statusOf } = await setup();
    await post(commands.income());
    // inconsistent on purpose: drain the native balance without consuming the lot
    await run("write", async (tx) => {
      const operation = newOperation({ type: "ADJUSTMENT" });
      await tx.operations.insert(operation);
      await tx.entries.insert(
        newEntry({
          operationId: operation.id,
          seq: await tx.ledgers.bumpSeq(),
          effectiveAt: new Date("2026-03-11T12:00:00.000Z"),
          postings: [
            { accountId: ids.bank, currency: { code: "USDC", kind: "CRYPTO", scale: 6 }, amount: "-10", functionalAmount: "-12000", rate: "1200" },
            { accountId: ids.food, amount: "12000" },
          ],
        }),
      );
    });
    await expect(close(ids.bank)).rejects.toBeInstanceOf(ValidationError);
    expect(await statusOf(ids.bank)).toBe("OPEN");
  });

  it("refuses to close an income or expense account that carries a balance (R9), whatever its kind", async () => {
    const { close, post, commands, ids, statusOf, stats } = await setup();
    await post(commands.opening({ amount: { currency: "ARS", amount: "1000" } }));
    await post(commands.expenseArs("250"));
    const before = await stats();
    await expect(close(ids.food)).rejects.toBeInstanceOf(ValidationError);
    expect(await statusOf(ids.food)).toBe("OPEN");
    expect(await stats()).toEqual(before);
  });

  it("closes an income or expense account that has nothing in it", async () => {
    const { close, ids, statusOf } = await setup();
    await close(ids.food);
    expect(await statusOf(ids.food)).toBe("CLOSED");
  });

  it("is a no-op, with no audit row, on an account that is already closed", async () => {
    const { close, run, ids } = await setup();
    await close(ids.savings);
    const before = (await run("read", (tx) => tx.audit.all())).length;
    await close(ids.savings);
    expect((await run("read", (tx) => tx.audit.all())).length).toBe(before);
  });

  it("stops postings to the closed account", async () => {
    const { close, post, commands, ids } = await setup();
    await close(ids.savings);
    await expect(post(commands.transfer())).rejects.toBeInstanceOf(AccountClosedError);
  });

  it("rejects an unknown account, a VIEWER and an archived ledger", async () => {
    const { close, run, ids } = await setup();
    await expect(close("00000000-0000-4000-8000-000000000000")).rejects.toBeInstanceOf(AccountNotFoundError);
    await run("write", (tx) => tx.members.add("viewer", "VIEWER"));
    await expect(close(ids.savings, { userId: "viewer" })).rejects.toBeInstanceOf(ForbiddenError);
    await run("write", (tx) => tx.ledgers.update({ status: "ARCHIVED" }));
    await expect(close(ids.savings)).rejects.toBeInstanceOf(LedgerArchivedError);
  });
});

describe("reopenAccount", () => {
  it("reopens a closed account, restores posting and writes one ACCOUNT_REOPENED audit row", async () => {
    const { close, reopen, post, commands, ids, run, statusOf } = await setup();
    await close(ids.savings);
    await reopen(ids.savings);
    expect(await statusOf(ids.savings)).toBe("OPEN");
    const audit = await run("read", (tx) => tx.audit.all());
    expect(audit.at(-1)).toMatchObject({ action: "ACCOUNT_REOPENED", entityId: ids.savings });
    await post(commands.opening({ amount: { currency: "ARS", amount: "10" } }));
    await expect(post(commands.transfer({ amount: { currency: "ARS", amount: "5" } }))).resolves.toMatchObject({ replayed: false });
  });

  it("is a no-op on an account that is already open and rejects an unknown one", async () => {
    const { reopen, run, ids } = await setup();
    const before = (await run("read", (tx) => tx.audit.all())).length;
    await reopen(ids.cash);
    expect((await run("read", (tx) => tx.audit.all())).length).toBe(before);
    await expect(reopen("00000000-0000-4000-8000-000000000000")).rejects.toBeInstanceOf(AccountNotFoundError);
  });

  it("forbids a VIEWER and refuses an archived ledger", async () => {
    const { close, reopen, run, ids } = await setup();
    await close(ids.savings);
    await run("write", (tx) => tx.members.add("viewer", "VIEWER"));
    await expect(reopen(ids.savings, { userId: "viewer" })).rejects.toBeInstanceOf(ForbiddenError);
    await run("write", (tx) => tx.ledgers.update({ status: "ARCHIVED" }));
    await expect(reopen(ids.savings)).rejects.toBeInstanceOf(LedgerArchivedError);
  });
});
