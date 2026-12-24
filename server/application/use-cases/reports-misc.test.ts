import { describe, expect, it } from "vitest";
import { ForbiddenError, NotAMemberError, ValidationError } from "@/server/application/errors";
import { SYSTEM_KEYS } from "@/server/application/system-keys";
import { forgetCategory } from "@/server/application/testing/deps";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { createCategory } from "@/server/application/use-cases/create-category";
import { getCashFlow } from "@/server/application/use-cases/get-cash-flow";
import { getIncomeExpense } from "@/server/application/use-cases/get-income-expense";
import { getLedgerOverview } from "@/server/application/use-cases/get-ledger-overview";
import { getNetWorthBridge } from "@/server/application/use-cases/get-net-worth-bridge";
import { getNetWorth } from "@/server/application/use-cases/get-net-worth";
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
    expect(ie.totals).toEqual({ income: "0.00", expense: "100.00", net: "-100.00" });
    const cf = await getCashFlow(world.deps, { ledgerId, actor: VIEWER, ...RANGE });
    expect(cf.total).toEqual({ inflow: "1000.00", outflow: "100.00", net: "900.00" });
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
    expect(report.categories.map((c) => [c.accountId, c.name, c.total])).toEqual([
      [id, "Comida", "50.00"],
      [ids.food, "Food", "100.00"],
    ]);
    expect(report.totals.expense).toBe("150.00");
  });

  it("the bridge reconciles over a ledger with a reversal", async () => {
    const { world, ledgerId, lunch } = await setup();
    await reverseOperation(world.deps, { ledgerId, actor: OWNER, operationId: lunch.operationId, idempotencyKey: "undo", reason: "oops" });
    const bridge = await getNetWorthBridge(world.deps, { ledgerId, actor: OWNER, ...RANGE });
    expect(bridge).toMatchObject({ opening: "0.00", closing: "1000.00", reconciles: true, complete: true });
    expect(bridge.lines).toMatchObject({ income: "0.00", expenses: "0.00", equityAndOpening: "1000.00" });
  });

  it.each([
    ["getIncomeExpense", getIncomeExpense],
    ["getCashFlow", getCashFlow],
    ["getNetWorthBridge", getNetWorthBridge],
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
    expect(await getNetWorth(world.deps, { ledgerId, actor: VIEWER })).toMatchObject({ displayCurrency: "USDC" });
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
