import { describe, expect, it } from "vitest";
import { ForbiddenError, NotAMemberError, ValidationError } from "@/server/application/errors";
import { SYSTEM_KEYS } from "@/server/application/system-keys";
import { forgetCategory } from "@/server/application/testing/deps";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { setupWalletWorld, walletCommands } from "@/server/application/testing/wallet-world";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { createCategory } from "@/server/application/use-cases/create-category";
import { getCashFlow } from "@/server/application/use-cases/get-cash-flow";
import { getIncomeExpense } from "@/server/application/use-cases/get-income-expense";
import { getLedgerOverview } from "@/server/application/use-cases/get-ledger-overview";
import { listAccounts } from "@/server/application/use-cases/list-accounts";
import { listLedgers } from "@/server/application/use-cases/list-ledgers";
import { listRates } from "@/server/application/use-cases/list-rates";
import { postOperation } from "@/server/application/use-cases/post-operation";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { setDisplayCurrency } from "@/server/application/use-cases/set-display-currency";

const VIEWER = { userId: "viewer" };
const RANGE = { from: "2026-03-01", to: "2026-03-31" };

async function setup() {
  const base = await setupPostingWorld();
  await base.run("write", (tx) => tx.members.add(VIEWER.userId, "VIEWER"));
  await base.post(base.commands.opening({ amount: { currency: "ARS", amount: "1000" } }));
  const lunch = await base.post(base.commands.expenseArs("100", { effectiveAt: "2026-03-10T13:00:00.000Z" }));
  return { ...base, lunch };
}

describe("period reports", () => {
  it("income vs expense and cash flow answer for a member", async () => {
    const { world, ledgerId } = await setup();
    const ie = await getIncomeExpense(world.deps, { ledgerId, actor: VIEWER, ...RANGE });
    expect(ie.currencies.map((c) => [c.currency, c.totals])).toEqual([["ARS", { income: "0", expense: "100", net: "-100" }]]);
    const cf = await getCashFlow(world.deps, { ledgerId, actor: VIEWER, ...RANGE });
    expect(cf.currencies.map((c) => [c.currency, c.total])).toEqual([
      ["ARS", { opening: "0", inflow: "0", outflow: "100", net: "-100", conversions: "0", adjustments: "1000", closing: "900" }],
    ]);
  });

  it("shows one row per category, not per account", async () => {
    const { world, ledgerId, commands, run, ids, lunch } = await setup();
    // As one recorded before the category was required.
    forgetCategory(world, ledgerId, lunch.operationId);
    const base = { ledgerId, actor: OWNER };
    const spending = await run("read", async (tx) => (await tx.accounts.info()).find((a) => a.systemKey === SYSTEM_KEYS.expenses)!.id);
    const { id } = await createCategory(world.deps, { ...base, type: "EXPENSE", name: "Comida", icon: "food", colour: "orange" });
    const spend = (amount: string, accountId: string) =>
      postOperation(world.deps, { ...base, command: commands.expenseArs(amount, { lines: [{ accountId, amount: { currency: "ARS", amount } }] }), categoryId: id });
    await spend("30", spending);
    await spend("20", ids.food);
    const annulled = await spend("7", spending);
    await reverseOperation(world.deps, { ...base, operationId: annulled.operationId, idempotencyKey: "annul", reason: "oops" });
    // A deleted category keeps naming what was spent under it.
    await run("write", (tx) => tx.categories.update(id, { status: "DELETED" }));

    const report = await getIncomeExpense(world.deps, { ...base, ...RANGE });

    // The lunch posted by `setup` has no category, so it stays under its account.
    expect(report.currencies[0]?.categories.map((c) => [c.accountId, c.name, c.total])).toEqual([
      [id, "Comida", "50"],
      [ids.food, "Food", "100"],
    ]);
    expect(report.currencies[0]?.totals.expense).toBe("150");
  });

  it("dates a corrected expense where its replacement is dated, not when it was corrected", async () => {
    const wallet = await setupWalletWorld();
    const commands = walletCommands(wallet);
    const base = { ledgerId: wallet.ledgerId, actor: OWNER };
    const expense = await wallet.post(commands.expense("100000", "Comida", "2026-01-15"));
    wallet.world.clock.set(new Date("2026-02-10T15:00:00.000Z"));
    const { categoryId, ...replacement } = commands.expense("90000", "Comida", "2026-01-15");
    await correctOperation(wallet.world.deps, { ...base, operationId: expense.operationId, reason: "was 90000", categoryId, confirmed: true, replacement: { idempotencyKey: "fix", ...replacement } });

    const report = await getIncomeExpense(wallet.world.deps, { ...base, from: "2026-01-01", to: "2026-02-28" });

    expect(report.currencies.map((c) => c.months.map((m) => [m.month, m.expense]))).toEqual([
      [
        ["2026-01", "90000"],
        ["2026-02", "0"],
      ],
    ]);
  });

  it("counts a corrected expense once, in the cash flow of the month it is dated", async () => {
    const wallet = await setupWalletWorld();
    const commands = walletCommands(wallet);
    const base = { ledgerId: wallet.ledgerId, actor: OWNER };
    const expense = await wallet.post(commands.expense("100000", "Comida", "2026-01-15"));
    wallet.world.clock.set(new Date("2026-02-10T15:00:00.000Z"));
    const { categoryId, ...replacement } = commands.expense("90000", "Comida", "2026-01-15");
    await correctOperation(wallet.world.deps, { ...base, operationId: expense.operationId, reason: "was 90000", categoryId, confirmed: true, replacement: { idempotencyKey: "fix", ...replacement } });

    const report = await getCashFlow(wallet.world.deps, { ...base, from: "2026-01-01", to: "2026-02-28" });

    expect(report.currencies.map((c) => c.months.map((m) => [m.month, m.outflow, m.closing]))).toEqual([
      [
        ["2026-01", "90000", "-90000"],
        ["2026-02", "0", "-90000"],
      ],
    ]);
  });

  it("lists first the currency with more movements", async () => {
    const wallet = await setupWalletWorld();
    const commands = walletCommands(wallet);
    await wallet.post(commands.openingUsd("100"));
    await wallet.post(commands.expenseUsd("1", "Ocio", "2026-03-05"));
    await wallet.post(commands.expense("250", "Comida", "2026-03-05"));

    const report = await getIncomeExpense(wallet.world.deps, { ledgerId: wallet.ledgerId, actor: OWNER, ...RANGE });

    expect(report.currencies.map((c) => [c.currency, c.totals.expense])).toEqual([
      ["USD", "1"],
      ["ARS", "250"],
    ]);
    const flow = await getCashFlow(wallet.world.deps, { ledgerId: wallet.ledgerId, actor: OWNER, ...RANGE });
    expect(flow.currencies.map((c) => c.currency)).toEqual(["USD", "ARS"]);
  });

  it.each([
    ["getIncomeExpense", getIncomeExpense],
    ["getCashFlow", getCashFlow],
  ] as const)("%s rejects a range that ends before it starts and a non-member", async (_name, report) => {
    const { world, ledgerId } = await setup();
    await expect(report(world.deps, { ledgerId, actor: OWNER, from: "2026-04-01", to: "2026-03-01" })).rejects.toBeInstanceOf(ValidationError);
    await expect(report(world.deps, { ledgerId, actor: OWNER, from: "2026-02-30", to: "2026-03-01" })).rejects.toBeInstanceOf(ValidationError);
    await expect(report(world.deps, { ledgerId, actor: { userId: "stranger" }, ...RANGE })).rejects.toBeInstanceOf(NotAMemberError);
  });
});

describe("display currency setting", () => {
  it("a VIEWER can set it, and still cannot post", async () => {
    const { world, ledgerId, post, commands } = await setup();
    await setDisplayCurrency(world.deps, { ledgerId, actor: VIEWER, currency: "USDC" });
    await expect(post(commands.expenseArs("1"), VIEWER)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await getLedgerOverview(world.deps, { ledgerId, actor: VIEWER })).toMatchObject({ displayCurrency: "USDC" });
  });

  it("clears with null and rejects an unknown code", async () => {
    const { world, ledgerId } = await setup();
    await setDisplayCurrency(world.deps, { ledgerId, actor: OWNER, currency: "USDC" });
    await setDisplayCurrency(world.deps, { ledgerId, actor: OWNER, currency: null });
    expect(await getLedgerOverview(world.deps, { ledgerId, actor: OWNER })).toMatchObject({ displayCurrency: "ARS" });
    await expect(setDisplayCurrency(world.deps, { ledgerId, actor: OWNER, currency: "XXX" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("writes no audit row and no journal entry (R8)", async () => {
    const { world, ledgerId, stats } = await setup();
    const before = await stats();
    await setDisplayCurrency(world.deps, { ledgerId, actor: VIEWER, currency: "USDC" });
    expect(await stats()).toEqual(before);
  });

  it("a stranger cannot set it", async () => {
    const { world, ledgerId } = await setup();
    await expect(setDisplayCurrency(world.deps, { ledgerId, actor: { userId: "stranger" }, currency: "USDC" })).rejects.toBeInstanceOf(NotAMemberError);
  });
});

describe("discovery", () => {
  it("listLedgers shows the ledgers of the actor with the role", async () => {
    const { world, ledgerId } = await setup();
    expect(await listLedgers(world.deps, { actor: VIEWER })).toEqual([
      { id: ledgerId, name: "Test ledger", functionalCurrency: "ARS", status: "ACTIVE", role: "VIEWER" },
    ]);
    expect(await listLedgers(world.deps, { actor: { userId: "nobody" } })).toEqual([]);
  });

  it("getLedgerOverview describes the ledger, the caller's role, currencies and members", async () => {
    const { world, ledgerId } = await setup();
    const overview = await getLedgerOverview(world.deps, { ledgerId, actor: VIEWER });
    expect(overview).toMatchObject({
      ledger: { id: ledgerId, name: "Test ledger", functionalCurrency: "ARS", status: "ACTIVE", defaultRateSource: "MANUAL" },
      role: "VIEWER",
      displayCurrency: "ARS",
    });
    expect(overview.currencies).toEqual(expect.arrayContaining([{ code: "ARS", kind: "FIAT", scale: 2 }, { code: "USDC", kind: "CRYPTO", scale: 6 }]));
    expect(overview.members).toEqual([{ userId: "u1", role: "OWNER" }, { userId: "viewer", role: "VIEWER" }]);
    await expect(getLedgerOverview(world.deps, { ledgerId, actor: { userId: "stranger" } })).rejects.toBeInstanceOf(NotAMemberError);
  });

  it("listAccounts returns the chart of accounts without balances, system accounts included", async () => {
    const { world, ledgerId, ids } = await setup();
    const accounts = await listAccounts(world.deps, { ledgerId, actor: VIEWER });
    expect(accounts.find((a) => a.id === ids.cash)).toMatchObject({ name: "Cash ARS", kind: "ASSET", currency: "ARS", subtype: "CASH", status: "OPEN", isSystem: false });
    expect(accounts.some((a) => a.isSystem && a.systemKey === "OPENING_BALANCES")).toBe(true);
    expect(accounts.every((a) => !("balance" in a))).toBe(true);
  });

  it("listRates returns JSON-safe rates", async () => {
    const { world, ledgerId } = await setup();
    const rates = await listRates(world.deps, { ledgerId, actor: VIEWER });
    expect(rates).toEqual([
      expect.objectContaining({ base: "USDC", quote: "ARS", rate: "1200", effectiveAt: "2026-03-09T00:00:00.000Z", source: "MANUAL", sourceType: "MANUAL", createdAt: expect.any(String) }),
    ]);
  });
});
