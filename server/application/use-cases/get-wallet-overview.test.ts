import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { NotAMemberError } from "@/server/application/errors";
import type { CategoryColourKey, CategoryIconKey, CategoryType } from "@/server/application/categories/consts";
import { forgetCategory } from "@/server/application/testing/deps";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupWalletWorld, walletCommands } from "@/server/application/testing/wallet-world";
import { assignCategory } from "@/server/application/use-cases/assign-category";
import { closeAccount } from "@/server/application/use-cases/close-account";
import { createAccount } from "@/server/application/use-cases/create-account";
import { createCategory } from "@/server/application/use-cases/create-category";
import { getIncomeExpense } from "@/server/application/use-cases/get-income-expense";
import { getWalletOverview } from "@/server/application/use-cases/get-wallet-overview";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";

async function setup() {
  const wallet = await setupWalletWorld();
  const commands = walletCommands(wallet);
  const overview = () => getWalletOverview(wallet.world.deps, { ledgerId: wallet.ledgerId, actor: OWNER });
  /** Annuls the operation, dated like it unless `date` says otherwise. */
  const reverse = (operationId: string, date?: string) =>
    reverseOperation(wallet.world.deps, {
      ledgerId: wallet.ledgerId,
      actor: OWNER,
      operationId,
      idempotencyKey: randomUUID(),
      reason: "wrong",
      ...(date !== undefined && { effectiveAt: new Date(`${date}T12:00:00.000Z`) }),
    });
  const base = { ledgerId: wallet.ledgerId, actor: OWNER };
  /** A category beyond the ones the wallet world makes. */
  const newCategory = async (name: string, type: CategoryType = "EXPENSE", icon: CategoryIconKey = "other", colour: CategoryColourKey = "neutral") =>
    (await createCategory(wallet.world.deps, { ...base, type, name, icon, colour })).id;
  /** Posts `command` and files it under the category. */
  const postUnder = async (categoryId: string, command: Record<string, unknown>) => {
    const posted = await wallet.post(command);
    await assignCategory(wallet.world.deps, { ...base, operationId: posted.operationId, categoryId });
    return posted;
  };
  /** One more money account, in `currency`. */
  const newAccount = async (name: string, currency: string) =>
    (await createAccount(wallet.world.deps, { ...base, kind: "ASSET", name, subtype: "BANK", currency, openedAt: "2000-01-01" })).accountId;
  return { ...wallet, commands, overview, reverse, newCategory, postUnder, newAccount };
}

/** A month of use: pesos and dollars, spending in two months, one income. */
async function sampleMonth() {
  const wallet = await setup();
  const { post, commands } = wallet;
  await post(commands.opening("Banco", "1000"));
  await post(commands.openingUsd("100"));
  const groceries = await post(commands.expense("250", "Comida", "2026-03-05"));
  await post(commands.expenseUsd("10", "Ocio", "2026-03-06"));
  await post(commands.expense("40", "Comida", "2026-02-20"));
  await post(commands.income("500", "2026-03-07"));
  return { ...wallet, groceries };
}

const balanceOf = (overview: Awaited<ReturnType<typeof getWalletOverview>>, name: string) => overview.accounts.find((a) => a.name === name);

describe("getWalletOverview", () => {
  it("adds up what is available per currency and what was spent and earned, never converting", async () => {
    const { overview, category } = await sampleMonth();
    const o = await overview();
    const look = { icon: "other", colour: "neutral" };

    expect(o).toMatchObject({ currency: "ARS", month: "2026-03" });
    expect(o.available).toEqual([
      { currency: "ARS", amount: "1210" },
      { currency: "USD", amount: "90" },
    ]);
    expect(o.flows.map((f) => f.currency)).toEqual(["ARS", "USD"]);
    expect(o.flows[0]).toMatchObject({ currency: "ARS", spent: "250", earned: "500" });
    expect(o.flows[0]!.trend.map((m) => m.month)).toEqual(["2025-10", "2025-11", "2025-12", "2026-01", "2026-02", "2026-03"]);
    expect(o.flows[0]!.trend.at(-2)).toEqual({ month: "2026-02", spent: "40", earned: "0" });
    expect(o.flows[1]).toMatchObject({ currency: "USD", spent: "10", earned: "0" });
    expect(o.spending).toEqual([
      { currency: "ARS", total: "250", categories: [{ categoryId: category("Comida"), name: "Comida", ...look, amount: "250", percent: 100 }] },
      { currency: "USD", total: "10", categories: [{ categoryId: category("Ocio"), name: "Ocio", ...look, amount: "10", percent: 100 }] },
    ]);
  });

  it("lists the money accounts with their balance and whether anything moved them", async () => {
    const { overview, id } = await sampleMonth();
    const o = await overview();

    expect(o.accounts.map((a) => a.name)).toEqual(["Banco", "Dólares", "Efectivo"]);
    expect(balanceOf(o, "Banco")).toEqual({ accountId: id("Banco"), name: "Banco", subtype: "BANK", currency: "ARS", balance: "1210", hasMovements: true });
    expect(balanceOf(o, "Efectivo")).toMatchObject({ balance: "0", hasMovements: false });
  });

  it("counts only incomes and expenses as money in and out, each currency on its own", async () => {
    const { record, post, commands, overview, id, category } = await setup();
    const movement = (kind: string, amount: string, over: Record<string, unknown> = {}) =>
      record({ kind, accountId: id("Banco"), amount, at: "2026-03-05T12:00:00.000Z", note: "", ...over });
    await movement("INCOME", "500000", { categoryId: category("Sueldo") });
    await movement("EXPENSE", "100000", { categoryId: category("Comida") });
    await movement("MOVE", "125000", { toAccountId: id("Dólares"), received: "100", categoryId: category("Cambios") });

    const before = await overview();
    expect(before.available).toEqual([
      { currency: "ARS", amount: "275000" },
      { currency: "USD", amount: "100" },
    ]);
    expect(before.flows.map(({ currency, earned, spent }) => ({ currency, earned, spent }))).toEqual([
      { currency: "ARS", earned: "500000", spent: "100000" },
      { currency: "USD", earned: "0", spent: "0" },
    ]);
    expect(before.spending.map(({ currency, total }) => ({ currency, total }))).toEqual([
      { currency: "ARS", total: "100000" },
      { currency: "USD", total: "0" },
    ]);

    await post(commands.adjustment("DECREASE", "1000", "2026-03-06"));

    const after = await overview();
    expect(after.available[0]).toEqual({ currency: "ARS", amount: "274000" });
    expect(after.flows).toEqual(before.flows);
    expect(after.spending).toEqual(before.spending);
  });

  it("lists FIAT before a busier crypto, and the busiest first in each", async () => {
    const { post, commands, overview, newAccount, id } = await setup();
    const bitcoin = await newAccount("Bitcoin", "BTC");
    await post(commands.openingUsd("100"));
    const lines = [{ accountId: id("Gastos"), amount: { currency: "BTC", amount: "0.001" } }];
    for (const day of ["01", "02", "03"]) await post(commands.expense("0.001", "Ocio", `2026-03-${day}`, { assetAccountId: bitcoin, lines }));

    const o = await overview();

    expect(o.currency).toBe("USD");
    expect(o.available.map((f) => f.currency)).toEqual(["USD", "ARS", "BTC"]);
    expect(o.flows.map((f) => f.currency)).toEqual(["USD", "ARS", "BTC"]);
    expect(o.spending.map((s) => s.currency)).toEqual(["USD", "ARS", "BTC"]);
  });

  it("does not force the ledger's own currency in when no account holds it", async () => {
    const { world, ledgerId, id, overview } = await setup();
    for (const name of ["Banco", "Efectivo"]) await closeAccount(world.deps, { ledgerId, actor: OWNER, accountId: id(name) });

    const o = await overview();

    expect(o.currency).toBe("USD");
    expect(o.available).toEqual([{ currency: "USD", amount: "0" }]);
    expect(o.flows.map((f) => f.currency)).toEqual(["USD"]);
    expect(o.spending.map((s) => s.currency)).toEqual(["USD"]);
  });

  it("shows a new wallet as empty, with each currency it holds", async () => {
    const { overview } = await setup();
    const o = await overview();

    expect(o.available).toEqual([
      { currency: "ARS", amount: "0" },
      { currency: "USD", amount: "0" },
    ]);
    expect(o.flows).toEqual([
      expect.objectContaining({ currency: "ARS", spent: "0", earned: "0" }),
      expect.objectContaining({ currency: "USD", spent: "0", earned: "0" }),
    ]);
    expect(o.flows[0]!.trend).toHaveLength(6);
    expect(o.spending).toEqual([
      { currency: "ARS", total: "0", categories: [] },
      { currency: "USD", total: "0", categories: [] },
    ]);
  });

  it("orders this month's categories by amount and gives each its share", async () => {
    const { post, commands, overview } = await setup();
    await post(commands.opening("Banco", "1000"));
    await post(commands.expense("100", "Salud", "2026-03-02"));
    await post(commands.expense("150", "Comida", "2026-03-03"));
    await post(commands.expense("50", "Comida", "2026-03-04"));

    const [pesos] = (await overview()).spending;

    expect(pesos!.total).toBe("300");
    expect(pesos!.categories.map((c) => [c.name, c.amount, c.percent])).toEqual([
      ["Comida", "200", 67],
      ["Salud", "100", 33],
    ]);
  });

  it("groups spending by category, not by account", async () => {
    const { commands, overview, reverse, newCategory, postUnder } = await setup();
    const supermarket = await newCategory("Super", "EXPENSE", "house", "violet");
    const delivery = await newCategory("Delivery", "EXPENSE", "food", "orange");
    await postUnder(supermarket, commands.expense("90", "Comida", "2026-03-02"));
    await postUnder(delivery, commands.expense("100", "Comida", "2026-03-03"));
    await postUnder(supermarket, commands.expense("60", "Salud", "2026-03-04"));
    await reverse((await postUnder(delivery, commands.expense("40", "Comida", "2026-03-05"))).operationId);

    const [pesos] = (await overview()).spending;

    expect(pesos!.categories).toEqual([
      { categoryId: supermarket, name: "Super", icon: "house", colour: "violet", amount: "150", percent: 60 },
      { categoryId: delivery, name: "Delivery", icon: "food", colour: "orange", amount: "100", percent: 40 },
    ]);
  });

  it("counts what is posted to the books' own expense and income accounts, under its category", async () => {
    const { commands, overview, newCategory, postUnder } = await setup();
    const supermarket = await newCategory("Super");
    const salary = await newCategory("Trabajo", "INCOME");
    await postUnder(supermarket, commands.expense("30", "Comida", "2026-03-02"));
    await postUnder(salary, commands.income("500", "2026-03-03"));

    const o = await overview();

    expect(o.spending[0]!.categories).toEqual([{ categoryId: supermarket, name: "Super", icon: "other", colour: "neutral", amount: "30", percent: 100 }]);
    expect(o.flows[0]).toMatchObject({ spent: "30", earned: "500" });
  });

  // Only what was recorded before the category was required has none.
  it("files what has no category under the account it was posted to, as the income and expense report does", async () => {
    const { world, ledgerId, id, post, commands, overview } = await setup();
    const { operationId } = await post(commands.expense("30", "Comida", "2026-03-02"));
    forgetCategory(world, ledgerId, operationId);

    expect((await overview()).spending[0]!.categories).toEqual([{ categoryId: id("Gastos"), name: "Gastos", icon: "other", colour: "neutral", amount: "30", percent: 100 }]);
  });

  it("does not file a posting under a category of another kind, as the income and expense report does not", async () => {
    const { id, category, post, commands, overview, run } = await setup();
    const { operationId } = await post(commands.expense("30", "Comida", "2026-03-02"));
    await run("write", (tx) => tx.categories.label(operationId, category("Sueldo")));

    const o = await overview();

    expect(o.spending[0]!.categories).toEqual([expect.objectContaining({ categoryId: id("Gastos"), name: "Gastos", amount: "30" })]);
    expect(o.flows[0]).toMatchObject({ spent: "30", earned: "0" });
  });

  // Only an import or the API writes to such an account.
  it("counts what an income or expense account of one's own took, as the income and expense report does", async () => {
    const { world, ledgerId, category, commands, overview, post, run } = await setup();
    const kiosk = randomUUID();
    const tips = randomUUID();
    await run("write", async (tx) => {
      await tx.accounts.create({ id: kiosk, kind: "EXPENSE", name: "Kiosco", subtype: "FOOD", openedAt: "2026-01-01" });
      await tx.accounts.create({ id: tips, kind: "INCOME", name: "Propinas", subtype: "SALARY", openedAt: "2026-01-01" });
    });
    await post(commands.expense("30", "Comida", "2026-03-02", { lines: [{ accountId: kiosk, amount: { currency: "ARS", amount: "30" } }] }));
    await post(commands.income("500", "2026-03-03", { incomeLines: [{ accountId: tips, amount: { currency: "ARS", amount: "500" } }] }));

    const o = await overview();
    const report = await getIncomeExpense(world.deps, { ledgerId, actor: OWNER, from: "2026-03-01", to: "2026-03-31" });

    expect(report.currencies[0]?.totals).toEqual({ income: "500", expense: "30", net: "470" });
    expect(o.flows[0]).toMatchObject({ spent: "30", earned: "500" });
    expect(o.spending[0]!.categories).toEqual([expect.objectContaining({ categoryId: category("Comida"), name: "Comida", amount: "30" })]);
    expect(report.currencies[0]?.categories).toContainEqual(expect.objectContaining({ accountId: category("Comida"), name: "Comida", total: "30" }));
  });

  it("counts none of the books' own result accounts but the two for spending and income", async () => {
    const { id, commands, overview, post } = await setup();
    await post(commands.expense("4", "Comida", "2026-03-02", { lines: [{ accountId: id("Diferencia sin conciliar"), amount: { currency: "ARS", amount: "4" } }] }));

    const o = await overview();

    expect(o.flows[0]).toMatchObject({ spent: "0" });
    expect(o.spending[0]!.categories).toEqual([]);
  });

  it("counts neither a move nor an adjustment as spending", async () => {
    const { post, commands, overview } = await setup();
    await post(commands.opening("Banco", "1000"));
    await post(commands.adjustment("DECREASE", "5", "2026-03-03"));
    await post(commands.transfer("100", "2026-03-04"));

    const o = await overview();

    expect(o.flows[0]).toMatchObject({ spent: "0", earned: "0" });
    expect(o.spending[0]!.categories).toEqual([]);
    expect(balanceOf(o, "Banco")?.balance).toBe("895");
    expect(balanceOf(o, "Efectivo")?.balance).toBe("100");
  });

  it("forgets an annulled expense, both it and its reversal", async () => {
    const { overview, reverse, groceries } = await sampleMonth();
    await reverse(groceries.operationId);

    const o = await overview();

    expect(o.flows[0]).toMatchObject({ spent: "0", earned: "500" });
    expect(o.spending[0]).toEqual({ currency: "ARS", total: "0", categories: [] });
    expect(balanceOf(o, "Banco")?.balance).toBe("1460");
  });

  it("counts an annulment on its own date, as the income and expense report does", async () => {
    const { world, ledgerId, category, post, commands, overview, reverse } = await setup();
    const spent = await post(commands.expense("1000", "Comida", "2026-02-20"));
    const earned = await post(commands.income("700", "2026-02-21"));
    await reverse(spent.operationId, "2026-03-05");
    await reverse(earned.operationId, "2026-03-05");
    await post(commands.expense("400", "Comida", "2026-03-06"));

    const o = await overview();
    const report = await getIncomeExpense(world.deps, { ledgerId, actor: OWNER, from: "2026-02-01", to: "2026-03-31" });

    expect(o.flows[0]!.trend.slice(-2)).toEqual([
      { month: "2026-02", spent: "1000", earned: "700" },
      { month: "2026-03", spent: "-600", earned: "-700" },
    ]);
    expect(o.flows[0]!.trend.slice(-2)).toEqual(report.currencies[0]!.months.map((m) => ({ month: m.month, spent: m.expense, earned: m.income })));
    expect(o.flows[0]).toMatchObject({ spent: "-600", earned: "-700" });
    expect(o.spending[0]).toStrictEqual({
      currency: "ARS",
      total: "-600",
      categories: [{ categoryId: category("Comida"), name: "Comida", icon: "other", colour: "neutral", amount: "-600" }],
    });
  });

  it("gives a share only to the categories with something spent, out of what those add up to", async () => {
    const { post, commands, overview, reverse } = await setup();
    const health = await post(commands.expense("100", "Salud", "2026-02-20"));
    await reverse(health.operationId, "2026-03-05");
    await post(commands.expense("300", "Comida", "2026-03-06"));
    await post(commands.expense("100", "Ocio", "2026-03-06"));

    const [pesos] = (await overview()).spending;

    expect(pesos!.total).toBe("300");
    expect(pesos!.categories.map((c) => [c.name, c.amount, c.percent])).toEqual([
      ["Comida", "300", 75],
      ["Ocio", "100", 25],
      ["Salud", "-100", undefined],
    ]);
  });

  it("still gives the shares when the month adds up to nothing", async () => {
    const { post, commands, overview, reverse } = await setup();
    const health = await post(commands.expense("100", "Salud", "2026-02-20"));
    await reverse(health.operationId, "2026-03-05");
    await post(commands.expense("100", "Comida", "2026-03-06"));

    const [pesos] = (await overview()).spending;

    expect(pesos!.total).toBe("0");
    expect(pesos!.categories.map((c) => [c.name, c.amount, c.percent])).toEqual([
      ["Comida", "100", 100],
      ["Salud", "-100", undefined],
    ]);
  });

  it("leaves out a category whose month nets to nothing", async () => {
    const { post, commands, overview, reverse } = await setup();
    const earlier = await post(commands.expense("100", "Comida", "2026-02-20"));
    await reverse(earlier.operationId, "2026-03-05");
    await post(commands.expense("100", "Comida", "2026-03-06"));

    const o = await overview();

    expect(o.flows[0]).toMatchObject({ spent: "0" });
    expect(o.spending[0]).toEqual({ currency: "ARS", total: "0", categories: [] });
  });

  it("does not bring back a currency no account holds for what was annulled on its own date", async () => {
    const { world, ledgerId, id, post, commands, overview, reverse } = await setup();
    await reverse((await post(commands.expenseUsd("10", "Ocio", "2026-03-06"))).operationId);
    await closeAccount(world.deps, { ledgerId, actor: OWNER, accountId: id("Dólares") });

    expect((await overview()).flows.map((f) => f.currency)).toEqual(["ARS"]);
  });

  it("offers an opening balance again once it is annulled", async () => {
    const { post, commands, overview, reverse } = await setup();
    const opening = await post(commands.opening("Banco", "1000"));
    await reverse(opening.operationId);

    expect(balanceOf(await overview(), "Banco")).toMatchObject({ balance: "0", hasMovements: false });
  });

  it("leaves what is dated after now out of the figures, though the account has moved", async () => {
    const { post, commands, overview, id } = await setup();
    await post(commands.opening("Banco", "1000"));
    await post(commands.expense("75", "Comida", "2026-03-11"));
    await post(commands.expense("20", "Comida", "2026-03-11", { assetAccountId: id("Efectivo") }));

    const o = await overview();

    expect(o.flows[0]).toMatchObject({ spent: "0" });
    expect(o.spending[0]!.categories).toEqual([]);
    expect(balanceOf(o, "Banco")?.balance).toBe("1000");
    expect(balanceOf(o, "Efectivo")).toMatchObject({ balance: "0", hasMovements: true });
  });

  it("drops a closed account that holds nothing", async () => {
    const { world, ledgerId, id, overview } = await setup();
    await closeAccount(world.deps, { ledgerId, actor: OWNER, accountId: id("Dólares") });

    const o = await overview();

    expect(o.accounts.map((a) => a.name)).toEqual(["Banco", "Efectivo"]);
    expect(o.available).toEqual([{ currency: "ARS", amount: "0" }]);
  });

  it("is refused to someone who is not a member", async () => {
    const { world, ledgerId } = await setup();
    await expect(getWalletOverview(world.deps, { ledgerId, actor: { userId: "stranger" } })).rejects.toBeInstanceOf(NotAMemberError);
  });
});
