import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { NotAMemberError, ValidationError } from "@/server/application/errors";
import type { UnitOfWork } from "@/server/application/ports";
import { forgetCategory } from "@/server/application/testing/deps";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupWalletWorld, walletCommands } from "@/server/application/testing/wallet-world";
import { assignCategory } from "@/server/application/use-cases/assign-category";
import { closeAccount } from "@/server/application/use-cases/close-account";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { createAccount } from "@/server/application/use-cases/create-account";
import { createCategory } from "@/server/application/use-cases/create-category";
import { getWalletMovements } from "@/server/application/use-cases/get-wallet-movements";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";

async function setup() {
  const wallet = await setupWalletWorld();
  const commands = walletCommands(wallet);
  const base = { ledgerId: wallet.ledgerId, actor: OWNER };
  const movements = (limit?: number) => getWalletMovements(wallet.world.deps, { ...base, ...(limit !== undefined && { limit }) });
  const items = async () => (await movements()).items;
  const correct = (operationId: string, { categoryId, ...replacement }: Record<string, unknown>) =>
    correctOperation(wallet.world.deps, {
      ...base,
      operationId,
      reason: "typo",
      replacement: { idempotencyKey: randomUUID(), ...replacement },
      ...(categoryId !== undefined && { categoryId: categoryId as string }),
    });
  const reverse = (operationId: string) => reverseOperation(wallet.world.deps, { ...base, operationId, idempotencyKey: randomUUID(), reason: "wrong" });
  /** Posts `command` as it could be before the category was required: with none. */
  const postUnlabelled = async (command: Record<string, unknown>) => {
    const posted = await wallet.post(command);
    forgetCategory(wallet.world, wallet.ledgerId, posted.operationId);
    return posted;
  };
  return { ...wallet, commands, movements, items, correct, reverse, postUnlabelled };
}

const money = (currency: string, amount: string) => ({ currency, amount });

describe("getWalletMovements", () => {
  it("lists live movements newest first and marks the edited one", async () => {
    const { world, post, commands, items, correct } = await setup();
    await post(commands.opening("Banco", "1000"));
    const a = await post(commands.expense("250", "Comida", "2026-03-05", { description: "A" }));
    await post(commands.expense("40", "Comida", "2026-03-08", { description: "B (03-08)" }));
    world.clock.set(new Date("2026-03-10T16:00:00.000Z"));
    await correct(a.operationId, commands.expense("300", "Comida", "2026-03-05", { description: "A' (03-05, correction of A)" }));

    const list = await items();

    expect(list.map((m) => m.description)).toEqual(["B (03-08)", "A' (03-05, correction of A)", "Saldo inicial"]);
    expect(list[1]).toMatchObject({
      type: "EXPENSE",
      effectiveAt: "2026-03-05T12:00:00.000Z",
      editedAt: "2026-03-10T16:00:00.000Z",
      direction: "OUT",
      amount: "-300",
      currency: "ARS",
      categoryName: "Comida",
      accountName: "Banco",
    });
    expect(list[0]!.editedAt).toBeUndefined();
  });

  it("keeps an edited movement in its place among those of the same date", async () => {
    const { world, post, commands, items, correct } = await setup();
    const first = await post(commands.expense("10", "Comida", "2026-03-05", { description: "first" }));
    world.clock.set(new Date("2026-03-10T15:01:00.000Z"));
    await post(commands.expense("20", "Comida", "2026-03-05", { description: "second" }));
    world.clock.set(new Date("2026-03-10T15:02:00.000Z"));
    await correct(first.operationId, commands.expense("11", "Comida", "2026-03-05", { description: "first, edited" }));

    expect((await items()).map((m) => m.description)).toEqual(["second", "first, edited"]);
  });

  it("takes name, look and title from the label, renamed or deleted included", async () => {
    const wallet = await setup();
    const { world, ledgerId, post, postUnlabelled, commands, items, run } = wallet;
    const base = { ledgerId, actor: OWNER };
    const label = async (operationId: string, type: "EXPENSE" | "TRANSFER", name: string) => {
      const { id: categoryId } = await createCategory(world.deps, { ...base, type, name, icon: "house", colour: "violet" });
      await assignCategory(world.deps, { ...base, operationId, categoryId });
      return categoryId;
    };
    const expense = await label((await post(commands.expense("250", "Comida", "2026-03-05", { description: "" }))).operationId, "EXPENSE", "Super");
    await label((await post(commands.transfer("100", "2026-03-04", { description: "" }))).operationId, "TRANSFER", "Ahorro");
    await postUnlabelled(commands.expense("10", "Comida", "2026-03-03", { description: "" }));
    await post(commands.expense("5", "Comida", "2026-03-02", { description: "typed" }));
    const look = { categoryIcon: "house", categoryColour: "violet" };

    expect(await items()).toMatchObject([
      { description: "Super", categoryName: "Super", ...look },
      { description: "Ahorro", categoryName: "Ahorro", direction: "MOVE", ...look },
      { description: "Sin categoría", accountName: "Banco" },
      { description: "typed", categoryName: "Comida" },
    ]);
    const [, , unlabelled] = await items();
    expect(unlabelled).not.toHaveProperty("categoryName");
    expect(unlabelled).not.toHaveProperty("categoryIcon");
    expect(unlabelled).not.toHaveProperty("categoryColour");

    await run("write", (tx) => tx.categories.update(expense, { name: "Almacén", colour: "teal" }));
    expect((await items())[0]).toMatchObject({ description: "Almacén", categoryName: "Almacén", categoryColour: "teal" });
    await run("write", (tx) => tx.categories.update(expense, { status: "DELETED" }));
    expect((await items())[0]).toMatchObject({ description: "Almacén", categoryName: "Almacén", categoryIcon: "house" });
  });

  // Only what was recorded before the category was required can be left with neither.
  it.each(["transfer", "buyUsd"] as const)("never leaves a %s with no note and no category without a title", async (kind) => {
    const { postUnlabelled, commands, items } = await setup();
    const over = { description: "" };
    await postUnlabelled(kind === "transfer" ? commands.transfer("100", "2026-03-04", over) : commands.buyUsd("500", "0.5", "2026-03-04", over));
    expect((await items())[0]!.description).toBe("Sin categoría");
  });

  it("leaves out an annulled movement and its reversal", async () => {
    const { post, commands, items, reverse } = await setup();
    await post(commands.opening("Banco", "1000"));
    const groceries = await post(commands.expense("250", "Comida", "2026-03-05"));
    await reverse(groceries.operationId);

    expect((await items()).map((m) => m.type)).toEqual(["OPENING_BALANCE"]);
  });

  it("signs money that enters or leaves and leaves a move unsigned", async () => {
    const { post, commands, items } = await setup();
    await post(commands.opening("Banco", "1000"));
    await post(commands.income("500", "2026-03-02"));
    await post(commands.transfer("100", "2026-03-03"));
    await post(commands.buyUsd("500", "0.5", "2026-03-04"));
    await post(commands.adjustment("DECREASE", "5", "2026-03-06"));

    const [adjustment, purchase, transfer, income, opening] = await items();

    expect(adjustment).toMatchObject({ type: "ADJUSTMENT", direction: "OUT", amount: "-5", accountName: "Banco" });
    expect(purchase).toMatchObject({ type: "CONVERSION", direction: "MOVE", amount: "500", currency: "ARS", accountName: "Banco", toAccountName: "Dólares", received: money("USD", "0.5") });
    expect(transfer).toMatchObject({ type: "TRANSFER", direction: "MOVE", amount: "100", currency: "ARS", accountName: "Banco", toAccountName: "Efectivo" });
    expect(transfer!.received).toBeUndefined();
    expect(income).toMatchObject({ type: "INCOME", direction: "IN", amount: "500", categoryName: "Sueldo", accountName: "Banco" });
    expect(opening).toMatchObject({ type: "OPENING_BALANCE", direction: "IN", amount: "1000", currency: "ARS", accountName: "Banco" });
    expect(opening!.categoryName).toBeUndefined();
    expect(adjustment!.categoryName).toBeUndefined();
  });

  it("gives the draft of what the quick-entry panel can hold", async () => {
    const { post, commands, items, id, category } = await setup();
    await post(commands.opening("Banco", "1000"));
    await post(commands.expense("250", "Comida", "2026-03-02", { description: "" }));
    await post(commands.income("500", "2026-03-03", { description: "March pay" }));
    await post(commands.transfer("100", "2026-03-04", { description: "" }));
    await post(commands.buyUsd("500", "0.5", "2026-03-05", { description: "savings" }));

    const [purchase, transfer, income, expense, opening] = await items();

    expect(expense!.draft).toEqual({ kind: "EXPENSE", accountId: id("Banco"), categoryId: category("Comida"), amount: "250", note: "" });
    expect(income!.draft).toEqual({ kind: "INCOME", accountId: id("Banco"), categoryId: category("Sueldo"), amount: "500", note: "March pay" });
    expect(transfer!.draft).toEqual({ kind: "MOVE", accountId: id("Banco"), toAccountId: id("Efectivo"), categoryId: category("Transferencias"), amount: "100", received: "", note: "" });
    expect(purchase!.draft).toEqual({ kind: "MOVE", accountId: id("Banco"), toAccountId: id("Dólares"), categoryId: category("Cambios"), amount: "500", received: "0.5", note: "savings" });
    expect(opening!.draft).toBeUndefined();
  });

  it("gives no draft for what the panel cannot hold", async () => {
    const { world, ledgerId, post, postUnlabelled, commands, items, id, category } = await setup();
    await post(commands.opening("Banco", "1000"));
    await post(commands.openingUsd("100", "100000"));
    const { accountId: crypto } = await createAccount(world.deps, { ledgerId, actor: OWNER, kind: "ASSET", name: "Cripto", subtype: "WALLET", currency: "USDC", openedAt: "2026-01-01" });
    await postUnlabelled(commands.expense("6", "Comida", "2026-03-08", { description: "with no label" }));
    await post({
      type: "CONVERSION",
      fromAccountId: id("Dólares"),
      toAccountId: crypto,
      from: money("USD", "10"),
      to: money("USDC", "10"),
      executedFunctional: money("ARS", "10000"),
      categoryId: category("Cambios"),
      effectiveAt: "2026-03-05T12:00:00.000Z",
      description: "between foreign currencies",
    });
    await post(commands.adjustment("INCREASE", "5", "2026-03-06", { description: "adjusted" }));
    const rounding = [{ accountId: id("Redondeo"), amount: money("ARS", "4") }];
    await post(commands.expense("4", "Comida", "2026-03-07", { lines: rounding, description: "on a system account" }));

    const list = await items();

    expect(list.filter((m) => m.draft !== undefined).map((m) => m.description)).toEqual([]);
  });

  // The panel files everything on the books' own two accounts, so saving an edit would move the amount there unseen.
  it("gives no draft for a movement on an income or expense account of one's own", async () => {
    const { post, commands, items, run } = await setup();
    const kiosk = randomUUID();
    const tips = randomUUID();
    await run("write", async (tx) => {
      await tx.accounts.create({ id: kiosk, kind: "EXPENSE", name: "Kiosco", subtype: "FOOD", openedAt: "2026-01-01" });
      await tx.accounts.create({ id: tips, kind: "INCOME", name: "Propinas", subtype: "SALARY", openedAt: "2026-01-01" });
    });
    await post(commands.expense("30", "Comida", "2026-03-02", { lines: [{ accountId: kiosk, amount: money("ARS", "30") }] }));
    await post(commands.income("500", "2026-03-03", { incomeLines: [{ accountId: tips, amount: money("ARS", "500") }] }));

    const list = await items();

    expect(list.map((m) => [m.categoryName, m.draft])).toEqual([
      ["Sueldo", undefined],
      ["Comida", undefined],
    ]);
  });

  it("gives no draft for a movement of a closed account, which the panel would refuse", async () => {
    const { world, ledgerId, post, commands, items, id } = await setup();
    await post(commands.transfer("100", "2026-03-02", { description: "to cash" }));
    await post(commands.expense("100", "Comida", "2026-03-03", { assetAccountId: id("Efectivo"), description: "paid in cash" }));
    await post(commands.expense("10", "Comida", "2026-03-04", { description: "paid by bank" }));
    await closeAccount(world.deps, { ledgerId, actor: OWNER, accountId: id("Efectivo") });

    expect((await items()).map((m) => [m.description, m.draft !== undefined])).toEqual([
      ["paid by bank", true],
      ["paid in cash", false],
      ["to cash", false],
    ]);
  });

  it("says a dollar expense with later dollar activity would lose its date", async () => {
    const { post, commands, items } = await setup();
    await post(commands.openingUsd("100", "100000"));
    await post(commands.expenseUsd("10", "Ocio", "2026-03-05", { description: "earlier" }));
    await post(commands.expenseUsd("10", "Ocio", "2026-03-06", { description: "later" }));
    await post(commands.expense("10", "Comida", "2026-03-01", { description: "pesos" }));

    expect((await items()).map((m) => [m.description, m.keepsDate])).toEqual([
      ["later", true],
      ["earlier", false],
      ["pesos", true],
      ["Saldo inicial en dólares", false],
    ]);
  });

  it("asks once per asset account and currency when lots last moved, however many movements there are", async () => {
    const { world, ledgerId, post, commands, id } = await setup();
    await post(commands.openingUsd("100", "100000"));
    await post(commands.buyUsd("1000", "1", "2026-03-02"));
    await post(commands.expenseUsd("10", "Ocio", "2026-03-05", { description: "earlier" }));
    await post(commands.expenseUsd("10", "Ocio", "2026-03-06", { description: "later" }));
    const asked: string[] = [];
    const uow: UnitOfWork = {
      listLedgers: (actor) => world.deps.uow.listLedgers(actor),
      run: (scope, fn, opts) =>
        world.deps.uow.run(
          scope,
          (tx) =>
            fn({
              ...tx,
              lots: {
                ...tx.lots,
                lastActivity: (accountId, currency, options) => {
                  asked.push(`${accountId} ${currency}`);
                  return tx.lots.lastActivity(accountId, currency, options);
                },
              },
            }),
          opts,
        ),
    };

    const { items } = await getWalletMovements({ ...world.deps, uow }, { ledgerId, actor: OWNER });

    // Not the category: it is no asset. Not the purchase's clearing account either: the dollar account already settles it.
    expect(asked).toEqual([`${id("Dólares")} USD`]);
    expect(items.map((m) => [m.description, m.keepsDate])).toEqual([
      ["later", true],
      ["earlier", false],
      ["Movimiento entre cuentas", false],
      ["Saldo inicial en dólares", false],
    ]);
  });

  it("says a movement in a locked period would lose its date", async () => {
    const { post, commands, items, run } = await setup();
    await post(commands.expense("10", "Comida", "2026-03-05", { description: "locked" }));
    await post(commands.expense("10", "Comida", "2026-03-06", { description: "open" }));
    await run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-05" }));

    expect((await items()).map((m) => [m.description, m.keepsDate])).toEqual([
      ["open", true],
      ["locked", false],
    ]);
  });

  it("returns at most the limit and says whether there is more", async () => {
    const { post, commands, movements } = await setup();
    await post(commands.expense("10", "Comida", "2026-03-05", { description: "older" }));
    await post(commands.expense("10", "Comida", "2026-03-06", { description: "newer" }));

    const one = await movements(1);
    expect(one.items.map((m) => m.description)).toEqual(["newer"]);
    expect(one.hasMore).toBe(true);
    expect((await movements(2)).hasMore).toBe(false);
  });

  it("returns thirty when no limit is given", async () => {
    const { post, commands, movements } = await setup();
    for (let day = 0; day < 31; day++) await post(commands.expense("1", "Comida", "2026-03-05"));

    const page = await movements();

    expect(page.items).toHaveLength(30);
    expect(page.hasMore).toBe(true);
  });

  it("refuses a limit outside 1 to 200 and anyone who is not a member", async () => {
    const { world, ledgerId, movements } = await setup();
    await expect(movements(0)).rejects.toBeInstanceOf(ValidationError);
    await expect(movements(201)).rejects.toBeInstanceOf(ValidationError);
    await expect(getWalletMovements(world.deps, { ledgerId, actor: { userId: "stranger" } })).rejects.toBeInstanceOf(NotAMemberError);
  });
});
