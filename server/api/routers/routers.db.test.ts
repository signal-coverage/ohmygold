import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createContext } from "@/server/api/trpc";
import { appRouter, createCaller } from "@/server/api/root";
import { createDb, type Db } from "@/server/db/client";
import { migratedDatabase, newId } from "@/server/db/testing/database";
import { defaultCategories } from "@/server/application/testing/default-categories";
import { openResultAccount, realDeps } from "@/server/infrastructure/prisma/testing/world";

const database = migratedDatabase();
let db: Db;
beforeAll(() => {
  db = createDb(database.url);
});
afterAll(async () => {
  await db.close();
});

const NOON = "2026-03-10T12:00:00.000Z";

function world() {
  const { deps, clock } = realDeps(db);
  const as = (userId: string | null) => createCaller(createContext({ userId, deps }));
  return { deps, clock, as };
}

async function addMember(ledgerId: string, userId: string, role: "VIEWER" | "EDITOR") {
  await database.query(`INSERT INTO ledger_member (id, "ledgerId", "userId", role, "createdBy") VALUES ($1, $2, $3, $4, 'test')`, [newId(), ledgerId, userId, role]);
}

/**
 * A ledger with ARS functional, USDC bank, ARS cash, salary, food and a USDC/ARS rate. All built through the API but the
 * salary and food accounts, which it refuses to open: books made before categories hold such accounts.
 */
async function bootstrap(userId = `owner-${randomUUID()}`) {
  const w = world();
  const api = w.as(userId);
  const ledgerId = randomUUID();
  await api.ledger.create({ ledgerId, name: "API ledger", functionalCurrency: "ARS" });
  const open = async (name: string, subtype: string, currency: string) =>
    (await api.account.create({ ledgerId, accountId: randomUUID(), kind: "ASSET", name, subtype, currency, openedAt: "2026-01-01" })).accountId;
  const ids = {
    bank: await open("Bank USDC", "BANK", "USDC"),
    cash: await open("Cash ARS", "CASH", "ARS"),
    salary: await openResultAccount(w.deps, ledgerId, { userId }, { kind: "INCOME", name: "Salary", subtype: "SALARY" }),
    food: await openResultAccount(w.deps, ledgerId, { userId }, { kind: "EXPENSE", name: "Food", subtype: "FOOD" }),
  };
  await api.rate.add({ ledgerId, rateId: randomUUID(), base: "USDC", quote: "ARS", rate: "1200", effectiveAt: "2026-03-09T00:00:00.000Z", source: "MANUAL", sourceType: "MANUAL" });
  const command = (over: Record<string, unknown>) => ({ idempotencyKey: `key-${randomUUID()}`, effectiveAt: NOON, description: "an operation", ...over });
  const commands = {
    income: (amount: string, over: Record<string, unknown> = {}) => command({ type: "INCOME", assetAccountId: ids.bank, incomeLines: [{ accountId: ids.salary, amount: { currency: "USDC", amount } }], ...over }),
    expense: (amount: string, over: Record<string, unknown> = {}) => command({ type: "EXPENSE", assetAccountId: ids.bank, lines: [{ accountId: ids.food, amount: { currency: "USDC", amount } }], ...over }),
    sell: (usdc: string, ars: string, over: Record<string, unknown> = {}) =>
      command({ type: "CONVERSION", fromAccountId: ids.bank, toAccountId: ids.cash, from: { currency: "USDC", amount: usdc }, to: { currency: "ARS", amount: ars }, ...over }),
    /** USDC to spend, without a movement that would need a category. */
    funds: (amount: string, over: Record<string, unknown> = {}) => command({ type: "OPENING_BALANCE", accountId: ids.bank, amount: { currency: "USDC", amount }, cost: { kind: "ASSUMED_AT_MARKET" }, ...over }),
  };
  const filed = defaultCategories(w.deps.uow, ledgerId, { userId });
  /** Posts through the API under a category of the command's type. */
  const post = async (command: Record<string, unknown>) => api.operation.post({ ledgerId, command, ...(await filed(command)) });
  return { ...w, api, userId, ledgerId, ids, commands, post };
}

describe("ledger router", () => {
  it("creates, lists, describes and archives a ledger", async () => {
    const { api, ledgerId, userId } = await bootstrap();
    expect(await api.ledger.list()).toEqual([{ id: ledgerId, name: "API ledger", functionalCurrency: "ARS", status: "ACTIVE", role: "OWNER" }]);
    const overview = await api.ledger.overview({ ledgerId });
    expect(overview).toMatchObject({ role: "OWNER", displayCurrency: "ARS", members: [{ userId, role: "OWNER" }] });
    expect((await api.ledger.systemCurrencies()).map((c) => c.code)).toEqual(expect.arrayContaining(["ARS", "USDC", "BTC"]));
    await api.ledger.archive({ ledgerId });
    expect((await api.ledger.overview({ ledgerId })).ledger.status).toBe("ARCHIVED");
    await expect(api.account.create({ ledgerId, kind: "ASSET", name: "Late", subtype: "X", currency: "ARS", openedAt: "2026-03-01" })).rejects.toMatchObject({ code: "UNPROCESSABLE_CONTENT", message: expect.stringContaining("archivado") });
  });

  it("locks and reopens a period", async () => {
    const { api, ledgerId } = await bootstrap();
    await api.ledger.lockPeriod({ ledgerId, date: "2026-03-05" });
    expect((await api.ledger.overview({ ledgerId })).ledger.lockedThrough).toBe("2026-03-05");
    await expect(api.ledger.lockPeriod({ ledgerId, date: "2026-03-10" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await api.ledger.reopenPeriod({ ledgerId, date: "2026-03-01", reason: "late invoice" });
    expect((await api.ledger.overview({ ledgerId })).ledger.lockedThrough).toBe("2026-03-01");
  });

  it("answers a repeated create with the same parameters as already done, and refuses other parameters", async () => {
    const { api, ledgerId } = await bootstrap();
    expect(await api.ledger.create({ ledgerId, name: "API ledger", functionalCurrency: "ARS" })).toEqual({ ledgerId, created: false });
    await expect(api.ledger.create({ ledgerId, name: "Another", functionalCurrency: "ARS" })).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("account and rate routers", () => {
  it("lists accounts and rates, replays a client id and closes and reopens an account", async () => {
    const { api, ledgerId, ids } = await bootstrap();
    const accounts = await api.account.list({ ledgerId });
    expect(accounts.find((a) => a.id === ids.cash)).toMatchObject({ name: "Cash ARS", currency: "ARS" });
    const again = await api.account.create({ ledgerId, accountId: ids.cash, kind: "ASSET", name: "Cash ARS", subtype: "CASH", currency: "ARS", openedAt: "2026-01-01" });
    expect(again).toEqual({ accountId: ids.cash, replayed: true });
    await api.account.close({ ledgerId, accountId: ids.cash });
    expect((await api.account.list({ ledgerId })).find((a) => a.id === ids.cash)?.status).toBe("CLOSED");
    await api.account.reopen({ ledgerId, accountId: ids.cash });
    expect((await api.account.list({ ledgerId })).find((a) => a.id === ids.cash)?.status).toBe("OPEN");

    const rates = await api.rate.list({ ledgerId });
    expect(rates).toEqual([expect.objectContaining({ base: "USDC", quote: "ARS", rate: "1200", source: "MANUAL" })]);
    await expect(api.rate.add({ ledgerId, rateId: rates[0]!.id, base: "USDC", quote: "ARS", rate: "999", effectiveAt: "2026-03-09T00:00:00.000Z", source: "MANUAL", sourceType: "MANUAL" })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("answers a malformed id as BAD_REQUEST, not as a server error", async () => {
    const { api, ledgerId } = await bootstrap();
    await expect(api.account.close({ ledgerId, accountId: "nope" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(api.ledger.overview({ ledgerId: "nope" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("operation, report, settings and audit routers", () => {
  it("runs the whole scenario through the API and ends with a clean integrity check", async () => {
    const { api, ledgerId, ids, commands, post } = await bootstrap();
    await post(commands.income("1000", { effectiveAt: "2026-03-10T10:00:00.000Z" }));
    const sale = await post(commands.sell("400", "492000.00", { effectiveAt: "2026-03-10T11:00:00.000Z" }));
    const lunch = await post(commands.expense("10", { effectiveAt: "2026-03-10T12:00:00.000Z" }));
    await api.operation.correct({ ledgerId, operationId: lunch.operationId, reason: "it was 12", replacement: commands.expense("12", { effectiveAt: "2026-03-10T12:00:00.000Z" }) });
    await api.operation.reverse({ ledgerId, operationId: sale.operationId, idempotencyKey: `undo-${randomUUID()}`, reason: "wrong price" });
    await api.operation.assert({ ledgerId, accountId: ids.bank, asOf: "2026-03-10T23:00:00.000Z", nativeAmount: "988" });

    const journal = await api.operation.journal({ ledgerId, limit: 3 });
    expect(journal.items).toHaveLength(3);
    expect(journal.nextCursor).toBeDefined();
    const all = await api.operation.journal({ ledgerId });
    expect(all.items.map((i) => i.seq)).toEqual([6, 5, 4, 3, 2, 1]);

    const balances = await api.report.balances({ ledgerId });
    expect(balances.lines.find((l) => l.accountId === ids.bank)).toMatchObject({ native: "988" });
    const netWorth = await api.report.netWorth({ ledgerId });
    expect(netWorth.currencies.flatMap((c) => c.lines).find((l) => l.accountId === ids.bank)).toMatchObject({ balance: "988" });

    const range = { ledgerId, from: "2026-03-01", to: "2026-03-31" };
    // The corrected lunch counts once; the annulled sale is neither income nor expense.
    const flows = await api.report.incomeExpense(range);
    expect(flows.currencies.map((c) => [c.currency, c.totals])).toEqual([["USDC", { income: "1000", expense: "12", net: "988" }]]);
    // The annulled sale leaves nothing in either currency's conversions.
    const still = { opening: "0", inflow: "0", outflow: "0", net: "0", conversions: "0", adjustments: "0", closing: "0" };
    expect((await api.report.cashFlow(range)).currencies.map((c) => [c.currency, c.total])).toEqual([
      ["ARS", still],
      ["USDC", { ...still, inflow: "1000", outflow: "12", net: "988", closing: "988" }],
    ]);
    expect((await api.report.statement({ ledgerId, accountId: ids.bank })).lines.length).toBeGreaterThan(0);

    const check = await api.audit.integrityCheck({ ledgerId });
    expect(check.findings).toEqual([]);
    expect(check.checkedEntries).toBe(6);
  });

  it("replays the same idempotency key and conflicts on a different payload", async () => {
    const { commands, post } = await bootstrap();
    const command = commands.income("5");
    const first = await post(command);
    expect(await post(command)).toMatchObject({ operationId: first.operationId, replayed: true });
    await expect(post({ ...command, description: "another description" })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("reports a balance in its own currency, whatever the age of the rates", async () => {
    const { api, ledgerId, commands, clock, post } = await bootstrap();
    await post(commands.income("10"));
    clock.set(new Date("2026-04-20T15:00:00.000Z"));
    const report = await api.report.netWorth({ ledgerId, asOf: "2026-04-20T15:00:00.000Z" });
    expect(report.currencies.find((c) => c.currency === "USDC")).toMatchObject({ total: "10" });
  });

  it("lets a member set their display currency, per user", async () => {
    const { api, ledgerId, as } = await bootstrap();
    const viewer = `viewer-${randomUUID()}`;
    await addMember(ledgerId, viewer, "VIEWER");
    await as(viewer).settings.setDisplayCurrency({ ledgerId, currency: "USDC" });
    expect((await as(viewer).ledger.overview({ ledgerId })).displayCurrency).toBe("USDC");
    expect((await api.ledger.overview({ ledgerId })).displayCurrency).toBe("ARS");
  });
});

describe("access control", () => {
  it("refuses a stranger on every procedure that takes a ledger", async () => {
    const { ledgerId, ids, commands, as } = await bootstrap();
    const stranger = as(`stranger-${randomUUID()}`);
    const range = { ledgerId, from: "2026-03-01", to: "2026-03-31" };
    const calls: [string, () => Promise<unknown>][] = [
      ["ledger.overview", () => stranger.ledger.overview({ ledgerId })],
      ["ledger.archive", () => stranger.ledger.archive({ ledgerId })],
      ["ledger.lockPeriod", () => stranger.ledger.lockPeriod({ ledgerId, date: "2026-03-01" })],
      ["ledger.reopenPeriod", () => stranger.ledger.reopenPeriod({ ledgerId, date: "2026-03-01", reason: "x" })],
      ["account.list", () => stranger.account.list({ ledgerId })],
      ["account.create", () => stranger.account.create({ ledgerId, kind: "ASSET", name: "X", subtype: "X", currency: "ARS", openedAt: "2026-03-01" })],
      ["account.close", () => stranger.account.close({ ledgerId, accountId: ids.food })],
      ["account.reopen", () => stranger.account.reopen({ ledgerId, accountId: ids.food })],
      ["rate.list", () => stranger.rate.list({ ledgerId })],
      ["rate.add", () => stranger.rate.add({ ledgerId, base: "BTC", quote: "ARS", rate: "1", effectiveAt: NOON, source: "MANUAL", sourceType: "MANUAL" })],
      ["operation.post", () => stranger.operation.post({ ledgerId, command: commands.income("1") })],
      ["operation.reverse", () => stranger.operation.reverse({ ledgerId, operationId: randomUUID(), idempotencyKey: "k", reason: "r" })],
      ["operation.correct", () => stranger.operation.correct({ ledgerId, operationId: randomUUID(), reason: "r", replacement: commands.income("1") })],
      ["operation.journal", () => stranger.operation.journal({ ledgerId })],
      ["operation.assert", () => stranger.operation.assert({ ledgerId, accountId: ids.bank, asOf: NOON, nativeAmount: "1" })],
      ["report.balances", () => stranger.report.balances({ ledgerId })],
      ["report.netWorth", () => stranger.report.netWorth({ ledgerId })],
      ["report.incomeExpense", () => stranger.report.incomeExpense(range)],
      ["report.cashFlow", () => stranger.report.cashFlow(range)],
      ["report.statement", () => stranger.report.statement({ ledgerId, accountId: ids.bank })],
      ["settings.setDisplayCurrency", () => stranger.settings.setDisplayCurrency({ ledgerId, currency: "USDC" })],
      ["audit.integrityCheck", () => stranger.audit.integrityCheck({ ledgerId })],
      ["category.assign", () => stranger.category.assign({ ledgerId, operationId: randomUUID(), categoryId: randomUUID() })],
      ["category.update", () => stranger.category.update({ ledgerId, categoryId: randomUUID(), name: "X", icon: "food", colour: "orange" })],
      ["category.remove", () => stranger.category.remove({ ledgerId, categoryId: randomUUID() })],
      ["wallet.overview", () => stranger.wallet.overview({ ledgerId })],
      ["wallet.movements", () => stranger.wallet.movements({ ledgerId })],
      ["wallet.record", () => stranger.wallet.record({ ledgerId, movement: { kind: "OPENING", accountId: ids.cash, amount: "1", idempotencyKey: "k" } })],
      ["wallet.remove", () => stranger.wallet.remove({ ledgerId, operationId: randomUUID(), idempotencyKey: "k" })],
    ];
    for (const [name, call] of calls) await expect(call(), name).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await stranger.ledger.list()).toEqual([]);
  });

  it("lets a VIEWER read and set their display currency but not write", async () => {
    const { ledgerId, ids, commands, as } = await bootstrap();
    const viewerId = `viewer-${randomUUID()}`;
    await addMember(ledgerId, viewerId, "VIEWER");
    const viewer = as(viewerId);
    expect((await viewer.report.netWorth({ ledgerId })).currencies).toEqual([]);
    expect((await viewer.account.list({ ledgerId })).length).toBeGreaterThan(0);
    await viewer.settings.setDisplayCurrency({ ledgerId, currency: null });
    await expect(viewer.operation.post({ ledgerId, command: commands.income("1") })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(viewer.account.close({ ledgerId, accountId: ids.food })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(viewer.ledger.archive({ ledgerId })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("answers UNAUTHORIZED without a user", async () => {
    const { as, ledgerId } = await bootstrap();
    await expect(as(null).ledger.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(as(null).report.netWorth({ ledgerId })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("wallet router", () => {
  type Caller = ReturnType<ReturnType<typeof world>["as"]>;
  const newCategory = async (api: Caller, ledgerId: string, type: "EXPENSE" | "INCOME", name: string) =>
    (await api.category.create({ ledgerId, type, name, icon: "other", colour: "neutral" })).id;

  it("makes one ready wallet when a new user asks twice at once", async () => {
    const api = world().as(`new-${randomUUID()}`);
    const [a, b] = await Promise.all([api.wallet.createStarter(), api.wallet.createStarter()]);
    const { ledgerId } = a;
    expect(b.ledgerId).toBe(ledgerId);
    expect([a.created, b.created].sort()).toEqual([false, true]);
    expect(await api.ledger.list()).toEqual([{ id: ledgerId, name: "Mi billetera", functionalCurrency: "ARS", status: "ACTIVE", role: "OWNER" }]);
    expect((await api.account.list({ ledgerId })).filter((account) => !account.isSystem)).toHaveLength(3);
    expect(await api.category.list({ ledgerId })).toEqual([]);
    expect((await api.wallet.movements({ ledgerId })).items).toEqual([]);
    expect((await api.audit.integrityCheck({ ledgerId })).findings).toEqual([]);
  });

  it("reads the home of a starter wallet", async () => {
    const api = world().as(`new-${randomUUID()}`);
    const { ledgerId } = await api.wallet.createStarter();
    const accounts = await api.account.list({ ledgerId });
    const id = (name: string) => accounts.find((account) => account.name === name)!.id;
    const post = (command: Record<string, unknown>, categoryId?: string) =>
      api.operation.post({ ledgerId, command: { idempotencyKey: randomUUID(), effectiveAt: NOON, ...command }, categoryId });
    const leisure = await newCategory(api, ledgerId, "EXPENSE", "Ocio");
    const usd = (amount: string) => ({ currency: "USD", amount });
    await post({ type: "OPENING_BALANCE", accountId: id("Dólares"), amount: usd("100"), cost: { kind: "EXPLICIT", functional: { currency: "ARS", amount: "100000" } }, effectiveAt: "2000-01-01T00:00:00.000Z", description: "Saldo inicial" });
    const rateOverrides = [{ base: "USD", quote: "ARS", rate: "1000", reason: "test rate" }];
    await post({ type: "EXPENSE", assetAccountId: id("Dólares"), lines: [{ accountId: id("Gastos"), amount: usd("10") }], description: "Ocio", rateOverrides }, leisure);

    // Dollars have the movements, so they come before the pesos the book was made with.
    expect((await api.wallet.overview({ ledgerId })).available).toEqual([
      { currency: "USD", amount: "90" },
      { currency: "ARS", amount: "0" },
    ]);
    expect(await api.wallet.movements({ ledgerId })).toMatchObject({
      hasMore: false,
      items: [
        { description: "Ocio", direction: "OUT", amount: "-10", currency: "USD", keepsDate: true },
        { description: "Saldo inicial", direction: "IN", amount: "100", keepsDate: true },
      ],
    });
    expect((await api.wallet.movements({ ledgerId, limit: 1 })).items).toHaveLength(1);
    expect((await api.operation.journal({ ledgerId, categoryId: leisure })).items).toMatchObject([{ description: "Ocio" }]);
    await expect(api.wallet.movements({ ledgerId, limit: 201 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("records a dollar expense once for one key, and removes it once", async () => {
    const api = world().as(`new-${randomUUID()}`);
    const { ledgerId } = await api.wallet.createStarter();
    const accounts = await api.account.list({ ledgerId });
    const id = (name: string) => accounts.find((account) => account.name === name)!.id;
    await api.wallet.record({ ledgerId, movement: { kind: "OPENING", accountId: id("Dólares"), amount: "3", idempotencyKey: randomUUID() } });
    const lunch = { kind: "EXPENSE" as const, accountId: id("Dólares"), categoryId: await newCategory(api, ledgerId, "EXPENSE", "Comida"), amount: "0.7", at: NOON, note: "", idempotencyKey: randomUUID() };

    const first = await api.wallet.record({ ledgerId, movement: lunch });
    expect(first).toMatchObject({ replayed: false, warnings: [] });
    expect(await api.wallet.record({ ledgerId, movement: lunch })).toEqual({ operationId: first.operationId, replayed: true, warnings: [] });
    expect((await api.wallet.movements({ ledgerId })).items).toHaveLength(2);

    const removal = { ledgerId, operationId: first.operationId, idempotencyKey: randomUUID() };
    const removed = await api.wallet.remove(removal);
    expect(removed.replayed).toBe(false);
    expect(await api.wallet.remove(removal)).toEqual({ ...removed, replayed: true });
    expect((await api.wallet.movements({ ledgerId })).items).toMatchObject([{ description: "Saldo inicial" }]);
    expect((await api.audit.integrityCheck({ ledgerId })).findings).toEqual([]);
  });

  it("edits movements that carry a receipt and an external reference", async () => {
    const api = world().as(`new-${randomUUID()}`);
    const { ledgerId } = await api.wallet.createStarter();
    const accounts = await api.account.list({ ledgerId });
    const id = (name: string) => accounts.find((account) => account.name === name)!.id;
    const salary = await newCategory(api, ledgerId, "INCOME", "Sueldo");
    const original = await api.operation.post({
      ledgerId,
      categoryId: salary,
      command: {
        type: "INCOME",
        assetAccountId: id("Dólares"),
        incomeLines: [{ accountId: id("Ingresos"), amount: { currency: "USD", amount: "10" } }],
        rateOverrides: [{ base: "USD", quote: "ARS", rate: "1100", reason: "test rate" }],
        effectiveAt: NOON,
        description: "Sueldo",
        externalRef: "bank-1",
        evidenceRef: "ticket.pdf",
        idempotencyKey: randomUUID(),
      },
    });
    const edit = { kind: "INCOME" as const, accountId: id("Dólares"), categoryId: salary, amount: "20", at: NOON, note: "", replaces: original.operationId, idempotencyKey: randomUUID() };
    const edited = await api.wallet.record({ ledgerId, movement: edit });
    expect(edited).toMatchObject({ replayed: false, warnings: [] });
    expect(await api.wallet.record({ ledgerId, movement: edit })).toMatchObject({ operationId: edited.operationId, replayed: true });
    const { rows } = await database.query(`SELECT id, "externalRef", "evidenceRef" FROM operation WHERE "ledgerId" = $1 AND type = 'INCOME' ORDER BY "recordedAt"`, [ledgerId]);
    expect(rows).toEqual([
      { id: original.operationId, externalRef: "bank-1", evidenceRef: "ticket.pdf" },
      { id: edited.operationId, externalRef: null, evidenceRef: "ticket.pdf" },
    ]);
    expect((await api.audit.integrityCheck({ ledgerId })).findings).toEqual([]);
  });

  it("answers UNAUTHORIZED without a user", async () => {
    await expect(world().as(null).wallet.createStarter()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("category router", () => {
  it("creates a category, lists it and refuses a twin", async () => {
    const { api, ledgerId } = await bootstrap();
    const input = { ledgerId, type: "EXPENSE", name: "Comida", icon: "food", colour: "orange" } as const;
    const { id } = await api.category.create(input);
    expect(await api.category.list({ ledgerId })).toEqual([{ id, type: "EXPENSE", name: "Comida", icon: "food", colour: "orange", movements: 0 }]);
    await expect(api.category.create(input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("renames a category and removes it once no movement has it", async () => {
    const { api, ledgerId, commands } = await bootstrap();
    const { id } = await api.category.create({ ledgerId, type: "EXPENSE", name: "Comida", icon: "food", colour: "orange" });
    await api.category.update({ ledgerId, categoryId: id, name: "Delivery", icon: "house", colour: "teal" });
    expect(await api.category.list({ ledgerId })).toEqual([{ id, type: "EXPENSE", name: "Delivery", icon: "house", colour: "teal", movements: 0 }]);

    await api.operation.post({ ledgerId, command: commands.funds("100", { effectiveAt: "2026-03-10T10:00:00.000Z" }) });
    const posted = await api.operation.post({ ledgerId, command: commands.expense("10"), categoryId: id });
    await expect(api.category.remove({ ledgerId, categoryId: id })).rejects.toMatchObject({ code: "UNPROCESSABLE_CONTENT", message: expect.stringContaining("está en 1 movimiento") });
    await api.operation.reverse({ ledgerId, operationId: posted.operationId, idempotencyKey: randomUUID(), reason: "undo" });
    await api.category.remove({ ledgerId, categoryId: id });
    expect(await api.category.list({ ledgerId })).toEqual([]);
    await expect(api.category.remove({ ledgerId, categoryId: id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await api.audit.integrityCheck({ ledgerId })).findings).toEqual([]);
  });

  it("labels a movement on post and on correct, and changes the label afterwards", async () => {
    const { api, ledgerId, commands } = await bootstrap();
    const create = async (name: string) => (await api.category.create({ ledgerId, type: "EXPENSE", name, icon: "food", colour: "orange" })).id;
    const [food, delivery] = [await create("Comida"), await create("Delivery")];
    await api.operation.post({ ledgerId, command: commands.funds("100", { effectiveAt: "2026-03-10T10:00:00.000Z" }) });
    const movements = async () => Object.fromEntries((await api.category.list({ ledgerId })).map((c) => [c.name, c.movements]));

    const command = commands.expense("10");
    const posted = await api.operation.post({ ledgerId, command, categoryId: food });
    await expect(api.operation.post({ ledgerId, command, categoryId: delivery })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await movements()).toEqual({ Comida: 1, Delivery: 0 });

    const corrected = await api.operation.correct({ ledgerId, operationId: posted.operationId, reason: "it was 12", replacement: commands.expense("12"), categoryId: delivery });
    expect(await movements()).toEqual({ Comida: 0, Delivery: 1 });

    await api.category.assign({ ledgerId, operationId: corrected.operationId, categoryId: food });
    expect(await movements()).toEqual({ Comida: 1, Delivery: 0 });
    await expect(api.category.assign({ ledgerId, operationId: posted.operationId, categoryId: food })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("ya no está vigente") });
    expect((await api.audit.integrityCheck({ ledgerId })).findings).toEqual([]);
  });
});

describe("the router", () => {
  it("exposes the expected top-level namespaces", () => {
    expect(Object.keys(appRouter._def.record).sort()).toEqual(["account", "audit", "category", "ledger", "operation", "rate", "report", "settings", "wallet", "workbook"]);
  });
});
