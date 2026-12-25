import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AccountNotFoundError, NotAMemberError, ValidationError } from "@/server/application/errors";
import { forgetCategory } from "@/server/application/testing/deps";
import { OWNER } from "@/server/application/testing/fixtures";
import { NOON, setupPostingWorld } from "@/server/application/testing/posting-world";
import { archiveLedger } from "@/server/application/use-cases/archive-ledger";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { createCategory } from "@/server/application/use-cases/create-category";
import { getAccountStatement } from "@/server/application/use-cases/get-account-statement";
import { getBalances } from "@/server/application/use-cases/get-balances";
import { getJournal } from "@/server/application/use-cases/get-journal";
import { getNetWorth } from "@/server/application/use-cases/get-net-worth";
import { listCategories } from "@/server/application/use-cases/list-categories";
import { postOperation } from "@/server/application/use-cases/post-operation";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";

const STRANGER = { userId: "stranger" };

async function setup() {
  const base = await setupPostingWorld();
  const opening = await base.post(base.commands.opening({ amount: { currency: "ARS", amount: "1000" } }));
  const lunch = await base.post(base.commands.expenseArs("100", { effectiveAt: "2026-03-10T13:00:00.000Z" }));
  return { ...base, opening, lunch };
}

describe("read use cases", () => {
  it("refuse a stranger and an unknown ledger, and still serve an archived ledger", async () => {
    const { world, ledgerId } = await setup();
    await expect(getNetWorth(world.deps, { ledgerId, actor: STRANGER })).rejects.toBeInstanceOf(NotAMemberError);
    await expect(getBalances(world.deps, { ledgerId: randomUUID(), actor: OWNER })).rejects.toBeInstanceOf(NotAMemberError);
    await archiveLedger(world.deps, { ledgerId, actor: OWNER });
    await expect(getNetWorth(world.deps, { ledgerId, actor: OWNER })).resolves.toMatchObject({ total: "900.00" });
  });

  it("getBalances lists every account with postings as of now", async () => {
    const { world, ledgerId, ids } = await setup();
    const result = await getBalances(world.deps, { ledgerId, actor: OWNER });
    expect(result.asOf).toBe("2026-03-10T15:00:00.000Z");
    expect(result.lines.find((l) => l.accountId === ids.cash)).toMatchObject({ native: "900", currency: "ARS" });
    expect(result.lines.find((l) => l.accountId === ids.food)).toMatchObject({ native: "100" });
  });

  it("leaves entries dated after asOf out of the balances", async () => {
    const { world, ledgerId, ids } = await setup();
    const result = await getBalances(world.deps, { ledgerId, actor: OWNER, asOf: new Date("2026-03-10T12:30:00.000Z") });
    expect(result.lines.find((l) => l.accountId === ids.cash)).toMatchObject({ native: "1000" });
    expect(result.lines.find((l) => l.accountId === ids.food)).toBeUndefined();
  });

  it("getNetWorth defaults to the functional currency and honours the display currency", async () => {
    const { world, ledgerId } = await setup();
    expect(await getNetWorth(world.deps, { ledgerId, actor: OWNER })).toMatchObject({ displayCurrency: "ARS", total: "900.00", complete: true });
    const inUsdc = await getNetWorth(world.deps, { ledgerId, actor: OWNER, displayCurrency: "USDC" });
    expect(inUsdc).toMatchObject({ displayCurrency: "USDC", total: "0.750000", complete: true });
    await expect(getNetWorth(world.deps, { ledgerId, actor: OWNER, displayCurrency: "XXX" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("uses the member's saved display currency when the input names none", async () => {
    const { world, ledgerId, run } = await setup();
    await run("write", (tx) => tx.members.setDisplayCurrency(OWNER.userId, "USDC"));
    expect(await getNetWorth(world.deps, { ledgerId, actor: OWNER })).toMatchObject({ displayCurrency: "USDC" });
  });

  it("recordedUpTo reproduces an earlier net worth after a later reversal", async () => {
    const { world, ledgerId, lunch } = await setup();
    const before = world.clock.now();
    world.clock.set(new Date("2026-03-11T15:00:00.000Z"));
    await reverseOperation(world.deps, { ledgerId, actor: OWNER, operationId: lunch.operationId, idempotencyKey: "undo", reason: "oops" });
    expect(await getNetWorth(world.deps, { ledgerId, actor: OWNER })).toMatchObject({ total: "1000.00" });
    expect(await getNetWorth(world.deps, { ledgerId, actor: OWNER, recordedUpTo: before })).toMatchObject({ total: "900.00" });
  });

  it("recordedUpTo without asOf values the holdings as they were valued then, not at today's rate age", async () => {
    const { world, ledgerId, post, commands } = await setup();
    await post(commands.income());
    const before = world.clock.now();
    expect(await getNetWorth(world.deps, { ledgerId, actor: OWNER })).toMatchObject({ total: "12900.00", complete: true });
    world.clock.set(new Date("2026-04-20T15:00:00.000Z"));
    expect(await getNetWorth(world.deps, { ledgerId, actor: OWNER, recordedUpTo: before })).toMatchObject({ total: "12900.00", complete: true });
    const balances = await getBalances(world.deps, { ledgerId, actor: OWNER, recordedUpTo: before });
    expect(balances.asOf).toBe(before.toISOString());
  });

  it("getAccountStatement lists the account's lines and refuses an unknown account", async () => {
    const { world, ledgerId, ids } = await setup();
    const statement = await getAccountStatement(world.deps, { ledgerId, actor: OWNER, accountId: ids.cash });
    expect(statement.lines.map((l) => [l.description.length > 0, l.type, l.native, l.runningNative])).toEqual([
      [true, "OPENING_BALANCE", "1000", "1000"],
      [true, "EXPENSE", "-100", "900"],
    ]);
    expect(statement.closing.native).toBe("900");
    await expect(getAccountStatement(world.deps, { ledgerId, actor: OWNER, accountId: randomUUID() })).rejects.toBeInstanceOf(AccountNotFoundError);
    await expect(getAccountStatement(world.deps, { ledgerId, actor: OWNER, accountId: ids.cash, from: "2026-03-12", to: "2026-03-01" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("titles a movement without note by its category", async () => {
    const { world, ledgerId, ids, commands, run } = await setup();
    const base = { ledgerId, actor: OWNER };
    const { id } = await createCategory(world.deps, { ...base, type: "EXPENSE", name: "Comida", icon: "food", colour: "orange" });
    const spend = (description: string) => postOperation(world.deps, { ...base, command: commands.expenseArs("10", { description }), categoryId: id });
    await spend("");
    await spend("Cena");
    // As one recorded before the category was required.
    forgetCategory(world, ledgerId, (await spend("")).operationId);
    await run("write", (tx) => tx.categories.update(id, { status: "DELETED" }));

    const statement = await getAccountStatement(world.deps, { ...base, accountId: ids.cash });

    // The two movements of `setup` come first and keep their notes.
    expect(statement.lines.slice(2).map((l) => l.description)).toEqual(["Comida", "Cena", "Sin categoría"]);
  });

  it("getJournal pages newest first without gaps or repeats, reversals and future entries included", async () => {
    const { world, ledgerId, ids, post, commands, lunch } = await setup();
    await post(commands.expenseArs("5", { effectiveAt: "2026-03-20T12:00:00.000Z" })); // future-dated
    await reverseOperation(world.deps, { ledgerId, actor: OWNER, operationId: lunch.operationId, idempotencyKey: "undo", reason: "oops" });

    const seen: number[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const result = await getJournal(world.deps, { ledgerId, actor: OWNER, limit: 2, ...(cursor !== undefined && { cursor }) });
      seen.push(...result.items.map((i) => i.seq));
      cursor = result.nextCursor;
      if (cursor === undefined) break;
    }
    expect(seen).toEqual([4, 3, 2, 1]);

    const all = await getJournal(world.deps, { ledgerId, actor: OWNER });
    expect(all.nextCursor).toBeUndefined();
    expect(all.items[0]).toMatchObject({ seq: 4, kind: "REVERSAL", type: "REVERSAL", reversesOperationId: lunch.operationId });
    expect(all.items[0]?.postings[0]).toStrictEqual({ accountId: expect.any(String), accountName: expect.any(String), currency: "ARS", amount: expect.any(String) });
    expect(all.items.at(-1)).toMatchObject({ seq: 1, kind: "POSTING", type: "OPENING_BALANCE", effectiveAt: NOON });

    const onFood = await getJournal(world.deps, { ledgerId, actor: OWNER, accountId: ids.food });
    expect(onFood.items.map((i) => i.seq)).toEqual([4, 3, 2]);
    await expect(getJournal(world.deps, { ledgerId, actor: OWNER, accountId: randomUUID() })).rejects.toBeInstanceOf(AccountNotFoundError);
    await expect(getJournal(world.deps, { ledgerId, actor: OWNER, cursor: "nope" })).rejects.toBeInstanceOf(ValidationError);
    await expect(getJournal(world.deps, { ledgerId, actor: OWNER, limit: 201 })).rejects.toBeInstanceOf(ValidationError);
  });

  it("getJournal tells what a conversion gave and what it received, and on its reversal what went back", async () => {
    const { world, ledgerId, ids, post, commands, run } = await setup();
    const dollars = await run("write", (tx) => tx.accounts.create({ id: randomUUID(), kind: "ASSET", name: "Dollars", subtype: "BANK", currency: "USD", openedAt: "2026-01-01" }));
    const pesos = { currency: "ARS", amount: "125000" };
    const bought = { currency: "USD", amount: "100" };
    const swap = await post(commands.conversion({ fromAccountId: ids.cash, toAccountId: dollars.id, from: pesos, to: bought }));
    const read = async () => (await getJournal(world.deps, { ledgerId, actor: OWNER })).items;

    const [conversion, ...others] = await read();
    expect(conversion?.conversion).toStrictEqual({ from: pesos, to: bought });
    expect(others).toHaveLength(2);
    for (const item of others) expect(item).not.toHaveProperty("conversion");

    await reverseOperation(world.deps, { ledgerId, actor: OWNER, operationId: swap.operationId, idempotencyKey: "undo", reason: "oops" });
    const [reversal] = await read();
    expect(reversal?.conversion).toStrictEqual({ from: bought, to: pesos });
  });

  it("filters the live movements of a category", async () => {
    const { world, ledgerId, commands } = await setup();
    const base = { ledgerId, actor: OWNER };
    const category = async (name: string) => (await createCategory(world.deps, { ...base, type: "EXPENSE", name, icon: "food", colour: "orange" })).id;
    const [food, other] = [await category("Comida"), await category("Delivery")];
    const spend = (amount: string, categoryId: string) => postOperation(world.deps, { ...base, command: commands.expenseArs(amount), categoryId });
    const correct = (operationId: string, amount: string, categoryId: string) =>
      correctOperation(world.deps, { ...base, operationId, reason: "wrong", replacement: commands.expenseArs(amount), categoryId });
    const kept = await spend("1", food);
    const annulled = await spend("2", food);
    const replaced = await spend("3", food);
    const movedAway = await spend("4", food);
    await spend("5", other);
    await reverseOperation(world.deps, { ...base, operationId: annulled.operationId, idempotencyKey: "annul", reason: "oops" });
    const replacement = await correct(replaced.operationId, "30", food);
    await correct(movedAway.operationId, "40", other);
    const inForce = [replacement.operationId, kept.operationId];

    const all = await getJournal(world.deps, { ...base, categoryId: food });
    expect(all.items.map((i) => i.operationId)).toEqual(inForce);
    expect(all.nextCursor).toBeUndefined();
    expect((await listCategories(world.deps, base)).find((c) => c.id === food)?.movements).toBe(all.items.length);

    const first = await getJournal(world.deps, { ...base, categoryId: food, limit: 1 });
    const second = await getJournal(world.deps, { ...base, categoryId: food, limit: 1, cursor: first.nextCursor! });
    expect([...first.items, ...second.items].map((i) => i.operationId)).toEqual(inForce);
    expect(second.nextCursor).toBeUndefined();
  });

  it("getJournal carries each movement's category, deleted ones included", async () => {
    const { world, ledgerId, commands, run, lunch } = await setup();
    // As one recorded before the category was required.
    forgetCategory(world, ledgerId, lunch.operationId);
    const base = { ledgerId, actor: OWNER };
    const look = { name: "Comida", icon: "food", colour: "orange" } as const;
    const { id } = await createCategory(world.deps, { ...base, type: "EXPENSE", ...look });
    await postOperation(world.deps, { ...base, command: commands.expenseArs("10"), categoryId: id });
    await run("write", (tx) => tx.categories.update(id, { status: "DELETED" }));

    const [labelled, ...unlabelled] = (await getJournal(world.deps, base)).items;

    expect(labelled?.category).toStrictEqual({ id, ...look });
    expect(unlabelled).toHaveLength(2);
    for (const item of unlabelled) expect(item).not.toHaveProperty("category");
  });
});
