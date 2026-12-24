import { describe, expect, it } from "vitest";
import { z } from "zod";
import { toChainRows } from "@/server/application/audit";
import { NotAMemberError } from "@/server/application/errors";
import { testWorld, type TestWorld } from "@/server/application/testing/deps";
import { OWNER } from "@/server/application/testing/fixtures";
import { createLedger } from "@/server/application/use-cases/create-ledger";
import { createStarterWallet } from "@/server/application/use-cases/create-starter-wallet";
import { verifyChain } from "@/server/domain";

const read = <T>(world: TestWorld, ledgerId: string, fn: Parameters<typeof world.unitOfWork.run<T>>[1]) => world.unitOfWork.run({ ledgerId, actor: OWNER, mode: "read" }, fn);

const ownAccounts = (world: TestWorld, ledgerId: string) => read(world, ledgerId, async (tx) => (await tx.accounts.info()).filter((a) => !a.isSystem));

describe("createStarterWallet", () => {
  it("gives a new user a wallet in pesos with its money accounts", async () => {
    const world = testWorld();
    const first = await createStarterWallet(world.deps, { actor: OWNER });
    expect(first.created).toBe(true);
    expect(z.uuid().safeParse(first.ledgerId).success).toBe(true);
    expect(await world.deps.uow.listLedgers(OWNER)).toMatchObject([{ id: first.ledgerId, name: "Mi billetera", functionalCurrency: "ARS", role: "OWNER" }]);
    const own = await ownAccounts(world, first.ledgerId);
    expect(own.map((a) => [a.name, a.kind, a.subtype, a.currency, a.openedAt]).sort()).toEqual(
      [
        ["Banco", "ASSET", "BANK", "ARS", "2000-01-01"],
        ["Efectivo", "ASSET", "CASH", "ARS", "2000-01-01"],
        ["Dólares", "ASSET", "BANK", "USD", "2000-01-01"],
      ].sort(),
    );
  });

  it("starts with no categories and no movements", async () => {
    const world = testWorld();
    const { ledgerId } = await createStarterWallet(world.deps, { actor: OWNER });
    expect(await read(world, ledgerId, (tx) => tx.categories.all())).toEqual([]);
    expect(await read(world, ledgerId, (tx) => tx.operations.all())).toEqual([]);
    expect(await read(world, ledgerId, (tx) => tx.entries.all())).toEqual([]);
  });

  it("audits the ledger and then each account it opens", async () => {
    const world = testWorld();
    const { ledgerId } = await createStarterWallet(world.deps, { actor: OWNER });
    const rows = await read(world, ledgerId, (tx) => tx.audit.all());
    expect(rows.map((r) => r.action)).toEqual(["LEDGER_CREATED", ...Array<string>(3).fill("ACCOUNT_CREATED")]);
    const bank = (await ownAccounts(world, ledgerId)).find((a) => a.name === "Banco")!;
    expect(rows[1]).toMatchObject({ actorId: OWNER.userId, entityType: "account", entityId: bank.id });
    expect(rows[1]?.after).toEqual({ kind: "ASSET", name: "Banco", subtype: "BANK", currency: "ARS", openedAt: "2000-01-01" });
    expect(verifyChain(toChainRows(ledgerId, rows))).toEqual({ ok: true });
  });

  it("makes one wallet when two tabs ask at once", async () => {
    const world = testWorld();
    const [a, b] = await Promise.all([createStarterWallet(world.deps, { actor: OWNER }), createStarterWallet(world.deps, { actor: OWNER })]);
    expect(a.ledgerId).toBe(b.ledgerId);
    expect([a.created, b.created].sort()).toEqual([false, true]);
    expect(await world.deps.uow.listLedgers(OWNER)).toHaveLength(1);
    expect(await ownAccounts(world, a.ledgerId)).toHaveLength(3);
  });

  it("gives nothing new to someone who already has a ledger", async () => {
    const world = testWorld();
    const { ledgerId } = await world.seed();
    expect(await createStarterWallet(world.deps, { actor: OWNER })).toEqual({ ledgerId, created: false });
    expect(await world.deps.uow.listLedgers(OWNER)).toHaveLength(1);
  });

  it("never hands a user a wallet they are not a member of", async () => {
    // The id comes from the user id alone, so the same user gets the same one anywhere.
    const { ledgerId } = await createStarterWallet(testWorld().deps, { actor: OWNER });
    const world = testWorld();
    await createLedger(world.deps, { ledgerId, name: "Mi billetera", functionalCurrency: "ARS", actor: { userId: "someone-else" } });
    await expect(createStarterWallet(world.deps, { actor: OWNER })).rejects.toBeInstanceOf(NotAMemberError);
    expect(await world.deps.uow.listLedgers(OWNER)).toEqual([]);
  });
});
