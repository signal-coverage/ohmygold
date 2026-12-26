import { describe, expect, it } from "vitest";
import { AccountHasMovementsError, ForbiddenError, IdempotencyConflictError, OperationNotFoundError, ValidationError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupWalletWorld, walletCommands } from "@/server/application/testing/wallet-world";
import { createAccount } from "@/server/application/use-cases/create-account";
import { AlreadyReversedError, PeriodLockedError } from "@/server/domain";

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
  const amountsOf = async (operationId: string) => (await entryOf(operationId)).postings.map((p) => `${p.amount.toFixed()} ${p.currency.code}`).sort();
  /** Everything a write could leave behind. */
  const books = () =>
    run("read", async (tx) => ({
      ledger: await tx.ledgers.get(),
      operations: (await tx.operations.all()).length,
      audit: (await tx.audit.all()).length,
    }));
  const openUsd = (amount = "100") => wallet.record(movement.opening("Dólares", amount));
  return { ...wallet, usd, movement, exchange, labelOf, operationOf, reversalOf, entryOf, amountsOf, books, openUsd };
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

    it("exchanges any two currencies, neither the ledger's own, and asks what arrived", async () => {
      const { world, ledgerId, record, exchange, openUsd, operationOf, movements, books } = await setup();
      await openUsd("1000");
      const { accountId: bitcoin } = await createAccount(world.deps, { ledgerId, actor: OWNER, kind: "ASSET", name: "Bitcoin", subtype: "WALLET", currency: "BTC", openedAt: "2000-01-01" });
      const buy = (over: Record<string, unknown>) => record(exchange("Dólares", "Banco", "1000", "2026-03-05", { toAccountId: bitcoin, ...over }));
      const before = await books();
      await expect(buy({})).rejects.toThrow("received: indique cuánto recibió en BTC");
      expect(await books()).toEqual(before);

      const { operationId } = await buy({ received: "0.0125" });

      expect(await operationOf(operationId)).toMatchObject({ type: "CONVERSION", payload: { from: { currency: "USD", amount: "1000" }, to: { currency: "BTC", amount: "0.0125" } } });
      const [movement] = await movements();
      expect(movement).toMatchObject({ operationId, direction: "MOVE", amount: "1000", currency: "USD", received: { currency: "BTC", amount: "0.0125" } });
      expect(movement!.draft).toMatchObject({ kind: "MOVE", toAccountId: bitcoin, amount: "1000", received: "0.0125" });
    });
  });

  describe("opening balances", () => {
    it("dates them when the account opened and records the dollars alone", async () => {
      const { openUsd, operationOf, entryOf, amountsOf } = await setup();
      const { operationId } = await openUsd("100");
      expect(await operationOf(operationId)).toMatchObject({ type: "OPENING_BALANCE", description: "Saldo inicial", effectiveDate: "2000-01-01" });
      expect((await entryOf(operationId)).effectiveAt.toISOString()).toBe("2000-01-01T00:00:00.000Z");
      expect(await amountsOf(operationId)).toEqual(["-100 USD", "100 USD"]);
    });

    it("needs no rate, in dollars or in pesos", async () => {
      const { record, movement, operationOf, amountsOf } = await setup();
      const dollars = await record(movement.opening("Dólares", "100"));
      expect(await amountsOf(dollars.operationId)).toEqual(["-100 USD", "100 USD"]);
      expect((await operationOf(dollars.operationId)).payload).not.toHaveProperty("cost");
      const pesos = await record(movement.opening("Banco", "1500"));
      expect(await amountsOf(pesos.operationId)).toEqual(["-1500 ARS", "1500 ARS"]);
    });

    it("cannot replace another operation", async () => {
      const { record, movement, openUsd } = await setup();
      const opening = await openUsd();
      await expect(record(movement.opening("Dólares", "50", { replaces: opening.operationId }))).rejects.toThrow(ValidationError);
    });

    it("is refused, writing nothing, for an account that already has one: two would double its money", async () => {
      const { record, movement, openUsd, books } = await setup();
      await openUsd("100");
      const before = await books();
      await expect(record(movement.opening("Dólares", "100"))).rejects.toThrow(AccountHasMovementsError);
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
      const request = movement.opening("Dólares", "100", { idempotencyKey: "opening" });
      const first = await record(request);
      const before = await books();
      expect(await record(request)).toEqual({ operationId: first.operationId, replayed: true, warnings: [] });
      expect(await books()).toEqual(before);
    });

    it("can be set again once annulled, along with everything else on the account", async () => {
      const { record, remove, movement, openUsd, overview, usd } = await setup();
      const account = async () => (await overview()).accounts.find((a) => a.accountId === usd);
      const opening = await openUsd("100");
      const lunch = await record(movement.expense("Dólares", "10", "2026-03-05"));
      await remove(lunch.operationId);
      await remove(opening.operationId);
      expect(await account()).toMatchObject({ hasMovements: false, balance: "0" });
      await expect(openUsd("80")).resolves.toMatchObject({ replayed: false });
      expect(await account()).toMatchObject({ hasMovements: true, balance: "80" });
    });
  });

  describe("dollars need no rate", () => {
    it("saves an expense in a book with no rate, as its amounts alone", async () => {
      const { record, movement, amountsOf, operationOf } = await setup();
      const lunch = await record(movement.expense("Dólares", "10", "2026-03-05"));
      expect(await amountsOf(lunch.operationId)).toEqual(["-10 USD", "10 USD"]);
      expect((await operationOf(lunch.operationId)).payload).not.toHaveProperty("rateOverrides");
    });

    it("saves an income as its amounts alone", async () => {
      const { record, movement, amountsOf, operationOf } = await setup();
      const income = await record(movement.income("Dólares", "10", "2026-03-05"));
      expect(await amountsOf(income.operationId)).toEqual(["-10 USD", "10 USD"]);
      expect((await operationOf(income.operationId)).payload).not.toHaveProperty("rateOverrides");
    });

    it("refuses a stated rate, whatever the movement, and writes nothing", async () => {
      const { record, movement, exchange, books } = await setup();
      const before = await books();
      for (const request of [
        movement.opening("Dólares", "100", { rate: "1000" }),
        movement.expense("Dólares", "10", "2026-03-05", { rate: "1000" }),
        movement.income("Dólares", "10", "2026-03-05", { rate: "1000" }),
        exchange("Banco", "Dólares", "1000", "2026-03-05", { received: "1", rate: "1000" }),
      ]) {
        await expect(record(request)).rejects.toThrow(ValidationError);
      }
      expect(await books()).toEqual(before);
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
      const income = movement.income("Dólares", "10", "2026-03-05", { idempotencyKey: "k" });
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
    it("what the wallet does not hold: other accounts, other categories, malformed input", async () => {
      const { record, movement, id, category, books } = await setup();
      const before = await books();
      for (const request of [
        movement.expense("Banco", "10", "2026-03-05", { categoryId: category("Sueldo") }),
        movement.expense("Banco", "10", "2026-03-05", { categoryId: id("Diferencia sin conciliar") }),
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
      expect((await overview()).spending).toMatchObject([
        { currency: "ARS", total: "300" },
        { currency: "USD", total: "0" },
      ]);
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
      const { record, movement, openUsd, amountsOf, overview, usd } = await setup();
      await openUsd();
      const original = await record(movement.expense("Dólares", "10", "2026-03-05"));
      const once = await record(movement.expense("Dólares", "100", "2026-03-05", { replaces: original.operationId }));
      const twice = await record(movement.expense("Dólares", "30", "2026-03-05", { replaces: once.operationId }));
      expect(await amountsOf(twice.operationId)).toEqual(["-30 USD", "30 USD"]);
      expect((await overview()).accounts.find((a) => a.accountId === usd)).toMatchObject({ balance: "70" });
    });

    it("edits an earlier dollar expense with its own date, behind the later one", async () => {
      const { record, movement, openUsd, operationOf, reversalOf } = await setup();
      await openUsd();
      const early = await record(movement.expense("Dólares", "10", "2026-03-05"));
      await record(movement.expense("Dólares", "5", "2026-03-07"));
      const edited = await record(movement.expense("Dólares", "12", "2026-03-05", { replaces: early.operationId }));
      expect((await operationOf(edited.operationId)).effectiveAt.toISOString()).toBe(at("2026-03-05"));
      expect((await reversalOf(early.operationId))?.effectiveAt.toISOString()).toBe(at("2026-03-05"));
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

    it("dates the reversal of a locked movement with its replacement, and replays", async () => {
      const { record, movement, reversalOf, books, run, world } = await setup();
      const original = await record(movement.expense("Banco", "100", "2026-03-02"));
      await run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-03" }));
      const request = movement.expense("Banco", "120", "2026-03-05", { replaces: original.operationId, idempotencyKey: "edit" });
      const once = await record(request);
      expect((await reversalOf(original.operationId))?.effectiveAt.toISOString()).toBe(at("2026-03-05"));
      const before = await books();
      world.clock.set(new Date("2026-03-20T15:00:00.000Z"));
      expect(await record(request)).toMatchObject({ operationId: once.operationId, replayed: true });
      expect(await books()).toEqual(before);
    });

    it("refuses what cannot be edited and leaves it as it was", async () => {
      const { record, remove, movement, books, run } = await setup();
      const gone = await record(movement.expense("Banco", "1", "2026-03-05"));
      await remove(gone.operationId);
      const locked = await record(movement.expense("Banco", "2", "2026-03-02"));
      await run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-03" }));
      const before = await books();
      await expect(record(movement.expense("Banco", "1", "2026-03-05", { replaces: gone.operationId }))).rejects.toThrow(AlreadyReversedError);
      await expect(record(movement.expense("Banco", "3", "2026-03-02", { replaces: locked.operationId }))).rejects.toThrow(PeriodLockedError);
      await expect(record(movement.expense("Banco", "1", "2026-03-05", { replaces: "00000000-0000-4000-8000-000000000000" }))).rejects.toThrow(OperationNotFoundError);
      expect(await books()).toEqual(before);
    });
  });
});
