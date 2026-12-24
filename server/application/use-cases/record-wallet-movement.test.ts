import { describe, expect, it } from "vitest";
import { AccountHasMovementsError, ForbiddenError, IdempotencyConflictError, OperationNotFoundError, OutOfOrderLotActivityError, ValidationError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupWalletWorld, walletCommands } from "@/server/application/testing/wallet-world";
import { createAccount } from "@/server/application/use-cases/create-account";
import { AlreadyReversedError, InsufficientLotsError, LotInUseError, PeriodLockedError, RateNotFoundError, d } from "@/server/domain";

const at = (date: string) => `${date}T12:00:00.000Z`;

async function setup() {
  const wallet = await setupWalletWorld();
  const { id, category, run } = wallet;
  const usd = id("Dólares");
  const movement = {
    opening: (account: string, amount: string, over: Record<string, unknown> = {}) => ({ kind: "OPENING", accountId: id(account), amount, ...over }),
    expense: (account: string, amount: string, date: string, over: Record<string, unknown> = {}) => ({
      kind: "EXPENSE",
      accountId: id(account),
      categoryId: category("Comida"),
      amount,
      at: at(date),
      note: "",
      ...over,
    }),
    income: (account: string, amount: string, date: string, over: Record<string, unknown> = {}) => ({
      kind: "INCOME",
      accountId: id(account),
      categoryId: category("Sueldo"),
      amount,
      at: at(date),
      note: "",
      ...over,
    }),
    move: (from: string, to: string, amount: string, date: string, over: Record<string, unknown> = {}) => ({
      kind: "MOVE",
      accountId: id(from),
      toAccountId: id(to),
      categoryId: category("Transferencias"),
      amount,
      at: at(date),
      note: "",
      ...over,
    }),
  };
  /** A move between currencies takes a category of another list. */
  const exchange = (from: string, to: string, amount: string, date: string, over: Record<string, unknown> = {}) =>
    movement.move(from, to, amount, date, { categoryId: category("Cambios"), ...over });
  const labelOf = (operationId: string) => run("read", (tx) => tx.categories.labelOf(operationId));
  const operationOf = async (operationId: string) => (await run("read", (tx) => tx.operations.get(operationId)))!;
  const reversalOf = (operationId: string) => run("read", (tx) => tx.operations.reversalOf(operationId));
  const entryOf = async (operationId: string) => (await run("read", (tx) => tx.entries.forOperation(operationId)))!;
  const functionalOf = async (operationId: string) => (await entryOf(operationId)).postings.map((p) => p.functionalAmount.toFixed()).sort();
  /** The rate the movement was valued at in dollars, and why. */
  const overrideOf = async (operationId: string) => ((await operationOf(operationId)).payload as { rateOverrides?: { rate: string; reason: string }[] }).rateOverrides?.[0];
  /** Everything a write could leave behind. */
  const books = () =>
    run("read", async (tx) => ({
      ledger: await tx.ledgers.get(),
      operations: (await tx.operations.all()).length,
      lots: await tx.lots.all(),
      audit: (await tx.audit.all()).length,
    }));
  const openUsd = (amount = "100", rate = "1000") => wallet.record(movement.opening("Dólares", amount, { rate }));
  return { ...wallet, usd, movement, exchange, labelOf, operationOf, reversalOf, entryOf, functionalOf, overrideOf, books, openUsd };
}

describe("recordWalletMovement", () => {
  describe("new movements", () => {
    it("records an expense in pesos and audits it as any posting", async () => {
      const { record, movement, entryOf, movements, run } = await setup();
      const result = await record(movement.expense("Banco", "250.50", "2026-03-05", { note: "  Almuerzo  " }));
      expect(result).toEqual({ operationId: expect.any(String), replayed: false, warnings: [] });
      expect((await entryOf(result.operationId)).effectiveAt.toISOString()).toBe(at("2026-03-05"));
      expect(await movements()).toMatchObject([{ description: "Almuerzo", amount: "-250.5", categoryName: "Comida", draft: { note: "Almuerzo" } }]);
      const audit = await run("read", (tx) => tx.audit.head());
      expect(audit).toMatchObject({ action: "OPERATION_POSTED", entityId: result.operationId, actorId: OWNER.userId, after: { payload: { type: "EXPENSE" } } });
    });

    it("records an expense on the books' expense account, under its category", async () => {
      const { record, movement, category, id, movements, entryOf, labelOf } = await setup();
      const { operationId } = await record(movement.expense("Banco", "250", "2026-03-05"));
      expect((await movements())[0]).toMatchObject({ operationId, description: "Comida", categoryName: "Comida", draft: { categoryId: category("Comida"), note: "" } });
      expect((await entryOf(operationId)).postings.map((p) => p.accountId).sort()).toEqual([id("Banco"), id("Gastos")].sort());
      expect(await labelOf(operationId)).toBe(category("Comida"));
    });

    it("records an income on the books' income account, under its category", async () => {
      const { record, movement, category, id, movements, entryOf } = await setup();
      const { operationId } = await record(movement.income("Banco", "250", "2026-03-05"));
      expect((await movements())[0]).toMatchObject({ operationId, categoryName: "Sueldo", draft: { kind: "INCOME", categoryId: category("Sueldo") } });
      expect((await entryOf(operationId)).postings.map((p) => p.accountId).sort()).toEqual([id("Banco"), id("Ingresos")].sort());
    });

    it("stores the note as typed, empty when there is none, and titles the movement by its category", async () => {
      const { record, movement, exchange, operationOf, movements } = await setup();
      const expense = await record(movement.expense("Banco", "10", "2026-03-07", { note: "   " }));
      const move = await record(movement.move("Banco", "Efectivo", "10", "2026-03-06"));
      const buy = await record(exchange("Banco", "Dólares", "1200", "2026-03-05", { received: "1", note: "Ahorro" }));
      for (const [operationId, description] of [[expense.operationId, ""], [move.operationId, ""], [buy.operationId, "Ahorro"]] as const) {
        expect((await operationOf(operationId)).description).toBe(description);
      }
      expect((await movements()).map((m) => [m.description, m.draft?.note])).toEqual([
        ["Comida", ""],
        ["Transferencias", ""],
        ["Ahorro", "Ahorro"],
      ]);
    });

    it("takes a transfer category between accounts of one currency and a conversion category between two", async () => {
      const { record, movement, exchange, category, labelOf, books } = await setup();
      const transfer = movement.move("Banco", "Efectivo", "10", "2026-03-05");
      const conversion = exchange("Banco", "Dólares", "1200", "2026-03-05", { received: "1" });
      const before = await books();
      await expect(record({ ...transfer, categoryId: category("Cambios") })).rejects.toThrow("categoryId: debe ser una categoría de transferencias");
      await expect(record({ ...conversion, categoryId: category("Transferencias") })).rejects.toThrow("categoryId: debe ser una categoría de conversiones");
      expect(await books()).toEqual(before);
      expect(await labelOf((await record(transfer)).operationId)).toBe(category("Transferencias"));
      expect(await labelOf((await record(conversion)).operationId)).toBe(category("Cambios"));
    });

    it("needs a category for everything but an opening balance", async () => {
      const { record, movement, books } = await setup();
      const before = await books();
      for (const request of [movement.expense("Banco", "10", "2026-03-05"), movement.income("Banco", "10", "2026-03-05"), movement.move("Banco", "Efectivo", "10", "2026-03-05")]) {
        await expect(record({ ...request, categoryId: undefined })).rejects.toThrow(/categoryId/);
      }
      expect(await books()).toEqual(before);
    });

    it("warns about a possible duplicate without refusing it", async () => {
      const { record, movement } = await setup();
      const first = await record(movement.expense("Banco", "10", "2026-03-05"));
      const second = await record(movement.expense("Banco", "10", "2026-03-05"));
      expect(second.warnings).toEqual([{ operationId: first.operationId, reason: "SAME_ACCOUNT_DATE_AMOUNT_AND_DESCRIPTION" }]);
    });

    it("moves between accounts of one currency as a transfer, whatever was said to arrive", async () => {
      const { record, movement, operationOf } = await setup();
      const move = await record(movement.move("Banco", "Efectivo", "500", "2026-03-05", { received: "3" }));
      expect(await operationOf(move.operationId)).toMatchObject({ type: "TRANSFER", payload: { amount: { currency: "ARS", amount: "500" } } });
    });

    it("exchanges in both directions, and asks what arrived", async () => {
      const { record, exchange, operationOf } = await setup();
      const buy = await record(exchange("Banco", "Dólares", "120000", "2026-03-05", { received: "100" }));
      const sell = await record(exchange("Dólares", "Banco", "10", "2026-03-06", { received: "13000" }));
      expect(await operationOf(buy.operationId)).toMatchObject({ type: "CONVERSION", payload: { from: { currency: "ARS", amount: "120000" }, to: { currency: "USD", amount: "100" } } });
      expect(await operationOf(sell.operationId)).toMatchObject({ type: "CONVERSION", payload: { from: { currency: "USD", amount: "10" }, to: { currency: "ARS", amount: "13000" } } });
      await expect(record(exchange("Banco", "Dólares", "120000", "2026-03-07"))).rejects.toThrow(/indique cuánto recibió/);
    });

    it("sends an exchange between two foreign currencies to the full form", async () => {
      const { world, ledgerId, record, exchange, openUsd, books } = await setup();
      await openUsd();
      const euros = await createAccount(world.deps, { ledgerId, actor: OWNER, kind: "ASSET", name: "Euros", subtype: "BANK", currency: "EUR", openedAt: "2000-01-01" });
      const before = await books();
      const refused = record(exchange("Dólares", "Banco", "10", "2026-03-05", { toAccountId: euros.accountId, received: "9" }));
      await expect(refused).rejects.toThrow(ValidationError);
      await expect(refused).rejects.toThrow(/Nueva operación/);
      expect(await books()).toEqual(before);
    });
  });

  describe("opening balances", () => {
    it("dates them when the account opened and costs dollars at the stated rate", async () => {
      const { openUsd, operationOf, entryOf } = await setup();
      const { operationId } = await openUsd("100", "1000");
      expect(await operationOf(operationId)).toMatchObject({ type: "OPENING_BALANCE", description: "Saldo inicial", effectiveDate: "2000-01-01" });
      const entry = await entryOf(operationId);
      expect(entry.effectiveAt.toISOString()).toBe("2000-01-01T00:00:00.000Z");
      expect(entry.postings[0]!.functionalAmount.toFixed()).toBe("100000");
    });

    it("rounds the cost half to even at the functional currency's scale", async () => {
      const { openUsd, entryOf } = await setup();
      const { operationId } = await openUsd("0.5", "1000.25");
      expect((await entryOf(operationId)).postings[0]!.functionalAmount.toFixed()).toBe("500.12");
    });

    it("needs a rate for dollars and none for pesos", async () => {
      const { record, movement, functionalOf, seqCount } = await setup();
      await expect(record(movement.opening("Dólares", "100"))).rejects.toThrow(ValidationError);
      expect(await seqCount()).toBe(0);
      const pesos = await record(movement.opening("Banco", "1500"));
      expect(await functionalOf(pesos.operationId)).toEqual(["-1500", "1500"]);
    });

    it("cannot replace another operation", async () => {
      const { record, movement, openUsd } = await setup();
      const opening = await openUsd();
      await expect(record(movement.opening("Dólares", "50", { rate: "1000", replaces: opening.operationId }))).rejects.toThrow(ValidationError);
    });

    it("is refused, writing nothing, for an account that already has one: two would double its money", async () => {
      const { record, movement, openUsd, books } = await setup();
      await openUsd("100", "1000");
      const before = await books();
      await expect(record(movement.opening("Dólares", "100", { rate: "1000" }))).rejects.toThrow(AccountHasMovementsError);
      expect(await books()).toEqual(before);
    });

    it("is refused for an account with any live movement, on either side of it", async () => {
      const { record, movement, books } = await setup();
      await record(movement.move("Banco", "Efectivo", "10", "2026-03-05"));
      const before = await books();
      for (const account of ["Banco", "Efectivo"]) {
        await expect(record(movement.opening(account, "100"))).rejects.toThrow(AccountHasMovementsError);
      }
      expect(await books()).toEqual(before);
    });

    it("is posted once when two are sent at the same time", async () => {
      const { record, movement, movements } = await setup();
      const results = await Promise.allSettled([record(movement.opening("Banco", "100")), record(movement.opening("Banco", "100"))]);
      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(await movements()).toHaveLength(1);
    });

    it("answers the same request again as a replay, not as a second one", async () => {
      const { record, movement, books } = await setup();
      const request = movement.opening("Dólares", "100", { rate: "1000", idempotencyKey: "opening" });
      const first = await record(request);
      const before = await books();
      expect(await record(request)).toEqual({ operationId: first.operationId, replayed: true, warnings: [] });
      expect(await books()).toEqual(before);
    });

    it("can be set again once annulled, along with everything else on the account", async () => {
      const { record, remove, movement, openUsd, overview, usd } = await setup();
      const account = async () => (await overview()).accounts.find((a) => a.accountId === usd);
      const opening = await openUsd("100", "1000");
      const lunch = await record(movement.expense("Dólares", "10", "2026-03-05"));
      await remove(lunch.operationId);
      await remove(opening.operationId);
      expect(await account()).toMatchObject({ hasMovements: false, balance: "0" });
      await expect(openUsd("80", "1000")).resolves.toMatchObject({ replayed: false });
      expect(await account()).toMatchObject({ hasMovements: true, balance: "80" });
    });
  });

  describe("the rate of a dollar expense", () => {
    it("is the cost of the dollars spent, so nothing is gained or lost", async () => {
      const { record, movement, openUsd, entryOf, functionalOf, overrideOf } = await setup();
      await openUsd();
      const lunch = await record(movement.expense("Dólares", "10", "2026-03-05"));
      expect((await entryOf(lunch.operationId)).postings).toHaveLength(2);
      expect(await functionalOf(lunch.operationId)).toEqual(["-10000", "10000"]);
      expect(await overrideOf(lunch.operationId)).toMatchObject({ rate: "1000", reason: "Costo de los dólares gastados" });
    });

    it("blends lots bought at two prices, even when the unit cost has no end", async () => {
      const { record, movement, exchange, openUsd, entryOf, functionalOf } = await setup();
      await openUsd("1", "1000");
      await record(exchange("Banco", "Dólares", "12000", "2026-03-04", { received: "10" }));
      const lunch = await record(movement.expense("Dólares", "3", "2026-03-05"));
      expect((await entryOf(lunch.operationId)).postings).toHaveLength(2);
      expect(await functionalOf(lunch.operationId)).toEqual(["-3400", "3400"]);
    });

    it("says so when the amount is worth less than a cent", async () => {
      const { record, movement, openUsd, books } = await setup();
      await openUsd("100", "0.1");
      const before = await books();
      await expect(record(movement.expense("Dólares", "0.01", "2026-03-05"))).rejects.toThrow(/demasiado chico/);
      expect(await books()).toEqual(before);
    });
  });

  describe("the rate of a dollar income", () => {
    it("is that of the latest exchange by its date, over an older lot", async () => {
      const { world, ledgerId, record, movement, exchange, openUsd, overrideOf, functionalOf } = await setup();
      await openUsd("100", "1000");
      await record(exchange("Banco", "Dólares", "120000", "2026-03-04", { received: "100" }));
      const cash = await createAccount(world.deps, { ledgerId, actor: OWNER, kind: "ASSET", name: "Caja en dólares", subtype: "CASH", currency: "USD", openedAt: "2000-01-01" });
      // Entered later but dated earlier: not the latest exchange.
      await record(exchange("Banco", "Dólares", "90000", "2026-03-03", { toAccountId: cash.accountId, received: "100" }));
      const income = await record(movement.income("Dólares", "10", "2026-03-05"));
      expect(await overrideOf(income.operationId)).toMatchObject({ rate: "1200", reason: "Cotización del último cambio" });
      expect(await functionalOf(income.operationId)).toEqual(["-12000", "12000"]);
    });

    it("counts a sale as an exchange and ignores an annulled one", async () => {
      const { record, remove, movement, exchange, openUsd, overrideOf } = await setup();
      await openUsd("100", "1000");
      const sale = await record(exchange("Dólares", "Banco", "10", "2026-03-04", { received: "13000" }));
      const first = await record(movement.income("Dólares", "1", "2026-03-05"));
      expect((await overrideOf(first.operationId))?.rate).toBe("1300");
      await remove(first.operationId);
      await remove(sale.operationId);
      const second = await record(movement.income("Dólares", "1", "2026-03-11"));
      expect(await overrideOf(second.operationId)).toMatchObject({ rate: "1000", reason: "Costo de los últimos dólares" });
    });

    it("prefers the stated rate, and is refused when there is nothing to go by", async () => {
      const { record, movement, overrideOf, books } = await setup();
      const before = await books();
      await expect(record(movement.income("Dólares", "10", "2026-03-05"))).rejects.toThrow(RateNotFoundError);
      expect(await books()).toEqual(before);
      const income = await record(movement.income("Dólares", "10", "2026-03-05", { rate: "1100" }));
      expect(await overrideOf(income.operationId)).toMatchObject({ rate: "1100", reason: "Valor del cambio indicado" });
    });

    it("needs none in pesos", async () => {
      const { record, movement, overrideOf } = await setup();
      const income = await record(movement.income("Banco", "10", "2026-03-05", { rate: "1100" }));
      expect(await overrideOf(income.operationId)).toBeUndefined();
    });
  });

  describe("replays", () => {
    it("answers a repeated request once, in pesos and in dollars", async () => {
      const { record, movement, exchange, openUsd, books } = await setup();
      await openUsd();
      for (const request of [
        movement.expense("Banco", "10", "2026-03-05", { idempotencyKey: "pesos" }),
        movement.expense("Dólares", "10", "2026-03-05", { idempotencyKey: "dollars" }),
        movement.income("Dólares", "10", "2026-03-06", { idempotencyKey: "income" }),
        exchange("Banco", "Dólares", "150000", "2026-03-07", { received: "100", idempotencyKey: "move" }),
      ]) {
        const first = await record(request);
        const before = await books();
        expect(await record(request)).toEqual({ operationId: first.operationId, replayed: true, warnings: [] });
        expect(await books()).toEqual(before);
      }
    });

    it("keeps the first rate even when a new one would now be found", async () => {
      const { record, movement, exchange, openUsd } = await setup();
      await openUsd("100", "1000");
      const request = movement.income("Dólares", "10", "2026-03-05", { idempotencyKey: "income" });
      const first = await record(request);
      await record(exchange("Banco", "Dólares", "150000", "2026-03-06", { received: "100" }));
      expect(await record(request)).toMatchObject({ operationId: first.operationId, replayed: true });
    });

    it("answers a repeated edit once, in pesos and in dollars", async () => {
      const { record, movement, openUsd, books } = await setup();
      await openUsd();
      for (const account of ["Banco", "Dólares"]) {
        const original = await record(movement.expense(account, "10", "2026-03-05"));
        const edit = movement.expense(account, "20", "2026-03-05", { replaces: original.operationId, idempotencyKey: `edit ${account}` });
        const first = await record(edit);
        expect(first.replayed).toBe(false);
        const before = await books();
        expect(await record(edit)).toEqual({ operationId: first.operationId, replayed: true, warnings: [] });
        expect(await books()).toEqual(before);
      }
    });

    it("replays after the category was renamed, and refuses the key for another category", async () => {
      const { record, movement, category, run, books } = await setup();
      const request = movement.expense("Banco", "10", "2026-03-05", { idempotencyKey: "k" });
      const first = await record(request);
      const edit = movement.expense("Banco", "20", "2026-03-05", { replaces: first.operationId, idempotencyKey: "edit" });
      const second = await record(edit);
      await run("write", (tx) => tx.categories.update(category("Comida"), { name: "Almuerzos" }));
      const before = await books();
      expect(await record(edit)).toEqual({ operationId: second.operationId, replayed: true, warnings: [] });
      expect(await record(request)).toEqual({ operationId: first.operationId, replayed: true, warnings: [] });
      for (const repeated of [request, edit]) await expect(record({ ...repeated, categoryId: category("Salud") })).rejects.toThrow(IdempotencyConflictError);
      expect(await books()).toEqual(before);
    });

    it("refuses the key for anything else", async () => {
      const { record, remove, movement, openUsd, books } = await setup();
      await openUsd();
      const income = movement.income("Dólares", "10", "2026-03-05", { rate: "1100", idempotencyKey: "k" });
      const first = await record(income);
      const other = await record(movement.expense("Banco", "5", "2026-03-05", { idempotencyKey: "other" }));
      const withoutReplaces = movement.expense("Banco", "6", "2026-03-05", { idempotencyKey: "edit" });
      const edit = { ...withoutReplaces, replaces: other.operationId };
      await record(edit);
      const gone = await record(movement.expense("Banco", "7", "2026-03-05"));
      await remove(gone.operationId, "removal");
      const before = await books();
      for (const request of [
        { ...income, amount: "11" },
        { ...income, rate: "1200" },
        { ...income, replaces: other.operationId },
        withoutReplaces,
        { ...edit, replaces: first.operationId },
        movement.expense("Dólares", "7", "2026-03-05", { idempotencyKey: "removal" }),
      ]) {
        await expect(record(request)).rejects.toThrow(IdempotencyConflictError);
      }
      expect(await books()).toEqual(before);
    });
  });

  describe("refusals leave the books untouched", () => {
    it("spending more dollars than there are, or before later dollar movements", async () => {
      const { record, movement, openUsd, books } = await setup();
      await openUsd();
      await record(movement.expense("Dólares", "10", "2026-03-05"));
      const before = await books();
      await expect(record(movement.expense("Dólares", "101", "2026-03-06"))).rejects.toThrow(InsufficientLotsError);
      await expect(record(movement.expense("Dólares", "1", "2026-03-01"))).rejects.toThrow(OutOfOrderLotActivityError);
      expect(await books()).toEqual(before);
    });

    it("what the wallet does not hold: other accounts, other categories, malformed input", async () => {
      const { record, movement, id, category, books } = await setup();
      const before = await books();
      for (const request of [
        movement.expense("Banco", "10", "2026-03-05", { categoryId: category("Sueldo") }),
        movement.expense("Banco", "10", "2026-03-05", { categoryId: id("Redondeo") }),
        movement.expense("Banco", "10", "2026-03-05", { accountId: id("Gastos") }),
        movement.expense("Banco", "0", "2026-03-05"),
        movement.expense("Banco", "10", "2026-03-05", { accountId: "nope" }),
        movement.expense("Banco", "10", "2026-03-05", { rate: "1000" }),
        movement.expense("Banco", "10", "2026-03-05", { at: "yesterday" }),
        { kind: "GIFT" },
      ]) {
        await expect(record(request)).rejects.toThrow(ValidationError);
      }
      expect(await books()).toEqual(before);
    });

    it("anything from a VIEWER", async () => {
      const { record, remove, movement, run } = await setup();
      const mine = await record(movement.expense("Banco", "10", "2026-03-05"));
      await run("write", (tx) => tx.members.add("viewer", "VIEWER"));
      await expect(record(movement.expense("Banco", "10", "2026-03-05"), { userId: "viewer" })).rejects.toThrow(ForbiddenError);
      await expect(remove(mine.operationId, "k", { userId: "viewer" })).rejects.toThrow(ForbiddenError);
    });
  });

  describe("editing", () => {
    it("keeps the date in pesos, dates the reversal with it and counts the spending once", async () => {
      const { record, movement, operationOf, reversalOf, overview, movements, run } = await setup();
      const original = await record(movement.expense("Banco", "250", "2026-03-05"));
      const edited = await record(movement.expense("Banco", "300", "2026-03-05", { replaces: original.operationId }));
      expect(await operationOf(edited.operationId)).toMatchObject({ supersedesOperationId: original.operationId, effectiveDate: "2026-03-05" });
      const reversal = await reversalOf(original.operationId);
      expect(reversal).toMatchObject({ description: "Editado desde el inicio" });
      expect(reversal?.effectiveAt.toISOString()).toBe(at("2026-03-05"));
      expect((await overview()).spending).toMatchObject([{ currency: "ARS", total: "300" }]);
      expect(await movements()).toMatchObject([{ operationId: edited.operationId, editedAt: expect.any(String) }]);
      expect(await run("read", (tx) => tx.audit.head())).toMatchObject({ action: "OPERATION_CORRECTED", after: { reason: "Editado desde el inicio" } });
    });

    it("gives the replacement the category chosen, and leaves the replaced one its own", async () => {
      const { record, movement, category, labelOf } = await setup();
      const original = await record(movement.expense("Banco", "250", "2026-03-05"));
      const edited = await record(movement.expense("Banco", "300", "2026-03-05", { categoryId: category("Salud"), replaces: original.operationId }));
      expect(await labelOf(edited.operationId)).toBe(category("Salud"));
      expect(await labelOf(original.operationId)).toBe(category("Comida"));
    });

    it("refuses another list's category in an edit, leaving the movement as it was", async () => {
      const { record, movement, category, books } = await setup();
      const original = await record(movement.expense("Banco", "250", "2026-03-05"));
      const before = await books();
      await expect(record(movement.expense("Banco", "250", "2026-03-05", { categoryId: category("Sueldo"), replaces: original.operationId }))).rejects.toThrow("debe ser una categoría de gastos");
      expect(await books()).toEqual(before);
    });

    it("does not warn about the operation it replaces", async () => {
      const { record, movement, category } = await setup();
      const original = await record(movement.expense("Banco", "250", "2026-03-05", { note: "Super" }));
      const edited = await record(movement.expense("Banco", "250", "2026-03-05", { note: "Super", categoryId: category("Hogar"), replaces: original.operationId }));
      expect(edited.warnings).toEqual([]);
    });

    it("edits the latest dollar expense again and again with its own date", async () => {
      const { record, movement, openUsd, functionalOf, run } = await setup();
      await openUsd();
      const original = await record(movement.expense("Dólares", "10", "2026-03-05"));
      const once = await record(movement.expense("Dólares", "100", "2026-03-05", { replaces: original.operationId }));
      const twice = await record(movement.expense("Dólares", "30", "2026-03-05", { replaces: once.operationId }));
      expect(await functionalOf(twice.operationId)).toEqual(["-30000", "30000"]);
      const [lot] = await run("read", (tx) => tx.lots.all());
      expect(lot?.qtyRemaining.toFixed()).toBe("70");
    });

    it("refuses an earlier dollar expense its date, and takes it dated after the later one", async () => {
      const { record, movement, openUsd, books } = await setup();
      await openUsd();
      const early = await record(movement.expense("Dólares", "10", "2026-03-05"));
      await record(movement.expense("Dólares", "5", "2026-03-07"));
      const before = await books();
      await expect(record(movement.expense("Dólares", "12", "2026-03-05", { replaces: early.operationId }))).rejects.toThrow(OutOfOrderLotActivityError);
      expect(await books()).toEqual(before);
      await expect(record(movement.expense("Dólares", "12", "2026-03-08", { replaces: early.operationId }))).resolves.toMatchObject({ replayed: false });
    });

    it("keeps the rate of an income without asking for it again", async () => {
      const { record, movement, overrideOf } = await setup();
      const original = await record(movement.income("Dólares", "10", "2026-03-05", { rate: "1100" }));
      const edited = await record(movement.income("Dólares", "20", "2026-03-05", { replaces: original.operationId }));
      expect(await overrideOf(edited.operationId)).toMatchObject({ rate: "1100", reason: "Valor del cambio indicado" });
      const restated = await record(movement.income("Dólares", "20", "2026-03-05", { rate: "1150", replaces: edited.operationId }));
      expect((await overrideOf(restated.operationId))?.rate).toBe("1150");
    });

    it("keeps the rate of an income that took it from the rate table", async () => {
      const { record, post, movement, overrideOf, id, category, run, openUsd } = await setup();
      await openUsd("100", "1000");
      await run("write", async (tx) => {
        await tx.rates.add({ id: "00000000-0000-4000-8000-000000000001", base: "USD", quote: "ARS", rate: d("1300"), effectiveAt: new Date("2026-03-04T00:00:00.000Z"), source: "MANUAL", sourceType: "MANUAL" });
      });
      const original = await post({
        type: "INCOME",
        assetAccountId: id("Dólares"),
        incomeLines: [{ accountId: id("Ingresos"), amount: { currency: "USD", amount: "10" } }],
        categoryId: category("Sueldo"),
        effectiveAt: at("2026-03-05"),
        description: "Sueldo",
      });
      const edited = await record(movement.income("Dólares", "20", "2026-03-05", { replaces: original.operationId }));
      expect((await overrideOf(edited.operationId))?.rate).toBe("1300");
    });

    it("carries the receipt over, and leaves the external reference on the version that owns it", async () => {
      const wallet = await setup();
      const { record, post, movement, operationOf } = wallet;
      const original = await post(walletCommands(wallet).expense("250", "Comida", "2026-03-05", { externalRef: "bank-1", evidenceRef: "ticket.pdf" }));
      const request = movement.expense("Banco", "300", "2026-03-05", { replaces: original.operationId, idempotencyKey: "edit" });
      const once = await record(request);
      expect(once.warnings).toEqual([]);
      const replacement = await operationOf(once.operationId);
      expect(replacement).toMatchObject({ evidenceRef: "ticket.pdf", supersedesOperationId: original.operationId, payload: { evidenceRef: "ticket.pdf" } });
      // An external reference is unique in the ledger for good, so the original keeps it and the chain leads to it.
      expect(replacement.externalRef).toBeUndefined();
      expect(replacement.payload).not.toHaveProperty("externalRef");
      expect((await operationOf(original.operationId)).externalRef).toBe("bank-1");
      expect(await record(request)).toMatchObject({ operationId: once.operationId, replayed: true });
      const twice = await record(movement.expense("Banco", "310", "2026-03-05", { replaces: once.operationId }));
      expect((await operationOf(twice.operationId)).evidenceRef).toBe("ticket.pdf");
    });

    it("refuses what cannot be edited and leaves it as it was", async () => {
      const { record, remove, movement, openUsd, books, run } = await setup();
      await openUsd();
      const income = await record(movement.income("Dólares", "10", "2026-03-05"));
      await record(movement.expense("Dólares", "105", "2026-03-06"));
      const gone = await record(movement.expense("Banco", "1", "2026-03-05"));
      await remove(gone.operationId);
      const locked = await record(movement.expense("Banco", "2", "2026-03-02"));
      await run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-03" }));
      const before = await books();
      await expect(record(movement.income("Dólares", "11", "2026-03-07", { replaces: income.operationId }))).rejects.toThrow(LotInUseError);
      await expect(record(movement.expense("Banco", "1", "2026-03-05", { replaces: gone.operationId }))).rejects.toThrow(AlreadyReversedError);
      await expect(record(movement.expense("Banco", "3", "2026-03-02", { replaces: locked.operationId }))).rejects.toThrow(PeriodLockedError);
      await expect(record(movement.expense("Banco", "1", "2026-03-05", { replaces: "00000000-0000-4000-8000-000000000000" }))).rejects.toThrow(OperationNotFoundError);
      expect(await books()).toEqual(before);
    });
  });
});
