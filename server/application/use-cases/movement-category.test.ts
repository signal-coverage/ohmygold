import { beforeEach, describe, expect, it } from "vitest";
import type { CategoryType } from "@/server/application/categories/consts";
import { IdempotencyConflictError, OperationNotFoundError, ValidationError } from "@/server/application/errors";
import { forgetCategory } from "@/server/application/testing/deps";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { assignCategory } from "@/server/application/use-cases/assign-category";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { createCategory } from "@/server/application/use-cases/create-category";
import { postOperation } from "@/server/application/use-cases/post-operation";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { updateCategory } from "@/server/application/use-cases/update-category";
import { LedgerArchivedError } from "@/server/domain";

let w: Awaited<ReturnType<typeof setupPostingWorld>>;
beforeEach(async () => {
  w = await setupPostingWorld();
});

const base = () => ({ ledgerId: w.ledgerId, actor: OWNER });
const category = async (name: string, type: CategoryType = "EXPENSE") => (await createCategory(w.world.deps, { ...base(), type, name, icon: "food", colour: "orange" })).id;
const post = (command: unknown, categoryId?: string) => postOperation(w.world.deps, { ...base(), command, confirmed: true, ...(categoryId !== undefined && { categoryId }) });
const correct = (operationId: string, replacement: unknown, categoryId?: string) =>
  correctOperation(w.world.deps, { ...base(), operationId, reason: "wrong", replacement, confirmed: true, ...(categoryId !== undefined && { categoryId }) });
const labelOf = (operationId: string) => w.run("read", (tx) => tx.categories.labelOf(operationId));
const operationCount = () => w.run("read", async (tx) => (await tx.operations.all()).length);
/** An expense recorded before the category was required: nothing can post one now. */
const unlabelledExpense = async () => {
  const { operationId } = await post(w.commands.expenseArs("20"), await category("Antes"));
  forgetCategory(w.world, w.ledgerId, operationId);
  return operationId;
};

const MISSING = "categoryId: elija una categoría";

describe("the category of a new movement", () => {
  it("labels the operation it posts", async () => {
    const id = await category("Comida");
    const { operationId } = await post(w.commands.expenseArs("10"), id);
    expect(await labelOf(operationId)).toBe(id);
  });

  it("refuses an expense, income, transfer or conversion without a category, writing nothing", async () => {
    const before = await w.stats();
    for (const command of [w.commands.expenseArs("10"), w.commands.income(), w.commands.transfer(), w.commands.conversion()]) {
      const attempt = post(command);
      await expect(attempt).rejects.toThrow(ValidationError);
      await expect(attempt).rejects.toThrow(MISSING);
    }
    expect(await w.stats()).toEqual(before);
    expect(await operationCount()).toBe(0);
  });

  it("asks none of an opening balance or an adjustment", async () => {
    await post(w.commands.opening());
    await post(w.commands.adjustment());
    expect(await operationCount()).toBe(2);
  });

  it("refuses a category of another type, a deleted one and an unknown one, writing nothing", async () => {
    const salary = await category("Sueldo", "INCOME");
    const gone = await category("Vieja");
    await w.run("write", (tx) => tx.categories.update(gone, { status: "DELETED" }));
    const before = await w.stats();
    const refused: [string, string][] = [
      [salary, "categoryId: debe ser una categoría de gastos"],
      [gone, "categoryId: la categoría fue eliminada"],
      ["6f1a0d8e-9c1b-4f55-8d0f-2b6a3f9c1a77", "categoryId: la categoría no existe"],
    ];
    for (const [categoryId, message] of refused) {
      const attempt = post(w.commands.expenseArs("10"), categoryId);
      await expect(attempt).rejects.toThrow(ValidationError);
      await expect(attempt).rejects.toThrow(message);
    }
    expect(await w.stats()).toEqual(before);
    expect(await operationCount()).toBe(0);
  });

  it("writes nothing when a correction names a category it cannot take", async () => {
    const { operationId } = await post(w.commands.expenseArs("10"), await category("Comida"));
    const before = await w.stats();
    await expect(correct(operationId, w.commands.expenseArs("20"), await category("Sueldo", "INCOME"))).rejects.toThrow("debe ser una categoría de gastos");
    expect(await w.stats()).toEqual({ ...before, audit: before.audit + 1 }); // the one row is the new category
    expect(await operationCount()).toBe(1);
  });

  it("refuses a category on an opening balance or an adjustment", async () => {
    const id = await category("Comida");
    await expect(post(w.commands.opening(), id)).rejects.toThrow("categoryId: un saldo inicial o un ajuste no llevan categoría");
    await expect(post(w.commands.adjustment(), id)).rejects.toThrow("categoryId: un saldo inicial o un ajuste no llevan categoría");
    expect(await operationCount()).toBe(0);
  });

  it("keeps the label on the reversal, and gives the replacement its own", async () => {
    const [food, delivery] = [await category("Comida"), await category("Delivery")];
    const original = await post(w.commands.expenseArs("10"), food);
    const result = await correct(original.operationId, w.commands.expenseArs("10"), delivery);
    expect(await labelOf(original.operationId)).toBe(food);
    expect(await labelOf(result.reversalOperationId)).toBe(food);
    expect(await labelOf(result.operationId)).toBe(delivery);
  });

  it("replays the same request after the category was renamed, and refuses the same key with another category", async () => {
    const [food, delivery] = [await category("Comida"), await category("Delivery")];
    const command = w.commands.expenseArs("10");
    const first = await post(command, food);
    await w.run("write", (tx) => tx.categories.update(food, { name: "Almuerzos" }));
    expect(await post(command, food)).toMatchObject({ operationId: first.operationId, replayed: true });
    expect(await post(command)).toMatchObject({ operationId: first.operationId, replayed: true });
    await expect(post(command, delivery)).rejects.toThrow(IdempotencyConflictError);
    expect(await labelOf(first.operationId)).toBe(food);
  });

  it("replays a correction with its category, and refuses the same key with another", async () => {
    const [food, delivery] = [await category("Comida"), await category("Delivery")];
    const original = await post(w.commands.expenseArs("10"), food);
    const replacement = w.commands.expenseArs("20");
    const first = await correct(original.operationId, replacement, delivery);
    expect(await correct(original.operationId, replacement, delivery)).toMatchObject({ operationId: first.operationId, replayed: true });
    await expect(correct(original.operationId, replacement, food)).rejects.toThrow(IdempotencyConflictError);
  });

  it("does not warn of a duplicate under another category", async () => {
    const [food, delivery] = [await category("Comida"), await category("Delivery")];
    const lunch = () => w.commands.expenseArs("10", { description: "lunch" });
    const first = await post(lunch(), food);
    expect((await post(lunch(), delivery)).warnings).toEqual([]);
    expect((await post(lunch(), food)).warnings).toEqual([{ operationId: first.operationId, reason: "SAME_ACCOUNT_DATE_AMOUNT_AND_DESCRIPTION" }]);
  });
});

describe("the category of a correction that names none", () => {
  it.each([
    ["TRANSFER", () => w.commands.transfer()],
    ["CONVERSION", () => w.commands.conversion()],
    ["EXPENSE", () => w.commands.expenseArs("10")],
  ] as const)("is the original's, for a replacement of the same type (%s)", async (type, command) => {
    const id = await category("Ahorro", type);
    const original = await post(command(), id);
    const result = await correct(original.operationId, command());
    expect(await labelOf(result.operationId)).toBe(id);
  });

  it("is missing, and refused, when the replacement is of another type or the original had none", async () => {
    const labelled = await post(w.commands.expenseArs("10"), await category("Comida"));
    const bare = await unlabelledExpense();
    const before = await w.stats();
    await expect(correct(labelled.operationId, w.commands.transfer())).rejects.toThrow(MISSING);
    await expect(correct(bare, w.commands.expenseArs("25"))).rejects.toThrow(MISSING);
    expect(await w.stats()).toEqual(before);
  });

  it("replays without writing anything, even after the label was changed", async () => {
    const [savings, rent] = [await category("Ahorro", "TRANSFER"), await category("Alquiler", "TRANSFER")];
    const original = await post(w.commands.transfer(), savings);
    const replacement = w.commands.transfer();
    const first = await correct(original.operationId, replacement);
    const before = await w.stats();

    expect(await correct(original.operationId, replacement)).toEqual({ ...first, replayed: true });
    expect(await correct(original.operationId, replacement, savings)).toEqual({ ...first, replayed: true });
    expect(await w.stats()).toEqual(before);
    expect(await labelOf(first.operationId)).toBe(savings);

    await assignCategory(w.world.deps, { ...base(), operationId: first.operationId, categoryId: rent });
    expect(await correct(original.operationId, replacement)).toEqual({ ...first, replayed: true });
    expect(await labelOf(first.operationId)).toBe(rent);
  });

  it("is still the original's when that category was deleted meanwhile", async () => {
    const savings = await category("Ahorro", "TRANSFER");
    const original = await post(w.commands.transfer(), savings);
    await w.run("write", (tx) => tx.categories.update(savings, { status: "DELETED" }));
    const result = await correct(original.operationId, w.commands.transfer());
    expect(await labelOf(result.operationId)).toBe(savings);
  });
});

describe("assignCategory", () => {
  const assign = (operationId: string, categoryId: string) => assignCategory(w.world.deps, { ...base(), operationId, categoryId });
  const changes = () => w.run("read", async (tx) => (await tx.audit.all()).filter((row) => row.action === "CATEGORY_CHANGED"));

  it("changes the category without a new operation, and audits it", async () => {
    const [food, delivery] = [await category("Comida"), await category("Delivery")];
    const { operationId } = await post(w.commands.expenseArs("10"), food);
    const before = await w.stats();
    await assign(operationId, delivery);
    expect(await labelOf(operationId)).toBe(delivery);
    expect(await w.stats()).toEqual({ ...before, audit: before.audit + 1 });
    expect(await operationCount()).toBe(1);
    expect(await changes()).toMatchObject([{ actorId: OWNER.userId, entityType: "operation", entityId: operationId, before: { categoryId: food }, after: { categoryId: delivery } }]);
  });

  it("labels a movement that had no category", async () => {
    const food = await category("Comida");
    const operationId = await unlabelledExpense();
    await assign(operationId, food);
    expect(await labelOf(operationId)).toBe(food);
    expect(await changes()).toMatchObject([{ before: { categoryId: null }, after: { categoryId: food } }]);
  });

  it("does nothing for the category it already has", async () => {
    const food = await category("Comida");
    const { operationId } = await post(w.commands.expenseArs("10"), food);
    const before = await w.stats();
    await assign(operationId, food);
    expect(await w.stats()).toEqual(before);
  });

  it("refuses a locked period, an annulled or replaced movement, and another type's category", async () => {
    const [food, delivery] = [await category("Comida"), await category("Delivery")];
    const salary = await category("Sueldo", "INCOME");
    const annulled = await post(w.commands.expenseArs("10"), food);
    const reversal = await reverseOperation(w.world.deps, { ...base(), operationId: annulled.operationId, idempotencyKey: "undo", reason: "undo" });
    const replaced = await post(w.commands.expenseArs("20"), food);
    await correct(replaced.operationId, w.commands.expenseArs("25"), food);
    const live = await post(w.commands.expenseArs("30"), food);

    for (const operationId of [annulled.operationId, reversal.reversalOperationId, replaced.operationId]) {
      await expect(assign(operationId, delivery)).rejects.toThrow(ValidationError);
      await expect(assign(operationId, delivery)).rejects.toThrow("el movimiento ya no está vigente");
    }
    await expect(assign(live.operationId, salary)).rejects.toThrow("debe ser una categoría de gastos");
    await w.run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-31" }));
    // No other date is offered: a category change has none to pick.
    await expect(assign(live.operationId, delivery)).rejects.toMatchObject({
      code: "CATEGORY_LOCKED",
      message: "Este movimiento está en un período bloqueado, así que su categoría no se puede cambiar. Para cambiarla, un propietario tiene que reabrir el período en Configuración.",
    });
    expect(await labelOf(live.operationId)).toBe(food);
    expect(await changes()).toEqual([]);
  });

  it("can still be renamed while a movement under it is in a locked period", async () => {
    const food = await category("Comida");
    await post(w.commands.expenseArs("10"), food);
    await w.run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-31" }));

    await updateCategory(w.world.deps, { ...base(), categoryId: food, name: "Alimentos", icon: "food", colour: "orange" });

    expect(await w.run("read", (tx) => tx.categories.get(food))).toMatchObject({ name: "Alimentos" });
  });

  it("changes it when the movement's account is closed", async () => {
    const [food, delivery] = [await category("Comida"), await category("Delivery")];
    const { operationId } = await post(w.commands.expenseArs("10"), food);
    await w.run("write", (tx) => tx.accounts.update(w.ids.bank, { status: "CLOSED" }));
    await assign(operationId, delivery);
    expect(await labelOf(operationId)).toBe(delivery);
  });

  it("refuses an opening balance, an archived book and a movement that does not exist", async () => {
    const food = await category("Comida");
    const opening = await post(w.commands.opening());
    await expect(assign(opening.operationId, food)).rejects.toThrow("un saldo inicial o un ajuste no llevan categoría");
    await expect(assign("6f1a0d8e-9c1b-4f55-8d0f-2b6a3f9c1a77", food)).rejects.toThrow(OperationNotFoundError);
    const operationId = await unlabelledExpense();
    await w.run("write", (tx) => tx.ledgers.update({ status: "ARCHIVED" }));
    await expect(assign(operationId, food)).rejects.toThrow(LedgerArchivedError);
    expect(await labelOf(operationId)).toBeNull();
  });
});
