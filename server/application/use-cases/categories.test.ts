import { beforeEach, describe, expect, it } from "vitest";
import type { CategoryType } from "@/server/application/categories/consts";
import { CategoryNotFoundError, ForbiddenError, ValidationError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { createCategory } from "@/server/application/use-cases/create-category";
import { deleteCategory } from "@/server/application/use-cases/delete-category";
import { listCategories } from "@/server/application/use-cases/list-categories";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { updateCategory } from "@/server/application/use-cases/update-category";
import { LedgerArchivedError } from "@/server/domain";

let w: Awaited<ReturnType<typeof setupPostingWorld>>;
beforeEach(async () => {
  w = await setupPostingWorld();
});

const base = () => ({ ledgerId: w.ledgerId, actor: OWNER });
const create = (name: string, type: CategoryType = "EXPENSE") => createCategory(w.world.deps, { ...base(), type, name, icon: "food", colour: "orange" });
const list = () => listCategories(w.world.deps, base());
const rename = (categoryId: string, name: string) => updateCategory(w.world.deps, { ...base(), categoryId, name, icon: "house", colour: "teal" });
const remove = (categoryId: string) => deleteCategory(w.world.deps, { ...base(), categoryId });
const lastAudit = async () => (await w.run("read", (tx) => tx.audit.all())).at(-1);

describe("categories", () => {
  it("starts with none", async () => expect(await list()).toEqual([]));

  it("tidies the name and refuses a twin in the same list only", async () => {
    await create("  Comida   rápida ");
    expect((await list())[0]).toMatchObject({ name: "Comida rápida", movements: 0 });
    await expect(create("comida RÁPIDA")).rejects.toThrow("ya existe una categoría con ese nombre");
    await expect(create("Comida rápida", "INCOME")).resolves.toBeDefined();
    await expect(create("   ")).rejects.toThrow(ValidationError);
    await expect(create("x".repeat(41))).rejects.toThrow(ValidationError);
  });

  it("lists the active ones by name, and frees the name of a deleted one", async () => {
    await create("Viajes");
    const { id } = await create("Ocio");
    await create("Árboles");
    await w.run("write", (tx) => tx.categories.update(id, { status: "DELETED" }));
    expect((await list()).map((c) => c.name)).toEqual(["Árboles", "Viajes"]);
    await expect(create("Ocio")).resolves.toBeDefined();
  });

  it("audits a new category", async () => {
    const { id } = await create("Comida");
    const audit = await w.run("read", (tx) => tx.audit.all());
    expect(audit.at(-1)).toMatchObject({ actorId: OWNER.userId, action: "CATEGORY_CREATED", entityType: "category", entityId: id, after: { type: "EXPENSE", name: "Comida", icon: "food", colour: "orange" } });
  });

  it("lets a viewer read the list but not add to it", async () => {
    const viewer = { userId: "viewer" };
    await w.run("write", (tx) => tx.members.add(viewer.userId, "VIEWER"));
    await expect(listCategories(w.world.deps, { ...base(), actor: viewer })).resolves.toEqual([]);
    await expect(createCategory(w.world.deps, { ...base(), actor: viewer, type: "EXPENSE", name: "Comida", icon: "food", colour: "orange" })).rejects.toThrow(ForbiddenError);
  });

  it("counts only live movements", async () => {
    const { id } = await create("Comida");
    const posted = await w.post(w.commands.expenseArs("10"));
    await w.run("write", (tx) => tx.categories.label(posted.operationId, id));
    expect((await list())[0]!.movements).toBe(1);
    await reverseOperation(w.world.deps, { ...base(), operationId: posted.operationId, idempotencyKey: "undo", reason: "undo" });
    expect((await list())[0]!.movements).toBe(0);
  });

  it("renames keeping icon and colour, even onto another spelling of its own name", async () => {
    const { id } = await create("comida");
    await updateCategory(w.world.deps, { ...base(), categoryId: id, name: "Comida", icon: "food", colour: "orange" });
    expect((await list())[0]).toMatchObject({ name: "Comida", icon: "food", colour: "orange" });
  });

  it("changes name, icon and colour, never the type, and audits it", async () => {
    const { id } = await create("Comida");
    await rename(id, "  Casa   propia ");
    expect(await list()).toEqual([{ id, type: "EXPENSE", name: "Casa propia", icon: "house", colour: "teal", movements: 0 }]);
    expect(await lastAudit()).toMatchObject({
      actorId: OWNER.userId,
      action: "CATEGORY_UPDATED",
      entityType: "category",
      entityId: id,
      before: { name: "Comida", icon: "food", colour: "orange" },
      after: { name: "Casa propia", icon: "house", colour: "teal" },
    });
  });

  it("holds a rename to the rules of a new name", async () => {
    const { id } = await create("Comida");
    await create("Ocio");
    await create("Sueldo", "INCOME");
    await expect(rename(id, " OCIO ")).rejects.toThrow("ya existe una categoría con ese nombre");
    await expect(rename(id, "   ")).rejects.toThrow(ValidationError);
    await expect(rename(id, "x".repeat(41))).rejects.toThrow(ValidationError);
    await expect(rename(id, "Sueldo")).resolves.toBeUndefined();
  });

  it("refuses to delete a category with live movements", async () => {
    const { id } = await create("Comida");
    const posted = await w.post(w.commands.expenseArs("10"));
    await w.run("write", (tx) => tx.categories.label(posted.operationId, id));
    await expect(deleteCategory(w.world.deps, { ...base(), categoryId: id })).rejects.toThrow("La categoría «Comida» está en 1 movimiento. Cámbiele la categoría antes de eliminarla.");
    await reverseOperation(w.world.deps, { ...base(), operationId: posted.operationId, idempotencyKey: "undo", reason: "undo" });
    await deleteCategory(w.world.deps, { ...base(), categoryId: id });
    expect(await list()).toEqual([]);
  });

  it("says how many movements keep a category in use", async () => {
    const { id } = await create("Comida");
    for (const amount of ["10", "20"]) {
      const { operationId } = await w.post(w.commands.expenseArs(amount));
      await w.run("write", (tx) => tx.categories.label(operationId, id));
    }
    await expect(remove(id)).rejects.toMatchObject({
      code: "CATEGORY_IN_USE",
      message: "La categoría «Comida» está en 2 movimientos. Cámbieles la categoría antes de eliminarla.",
    });
    expect(await list()).toHaveLength(1);
  });

  it("keeps a deleted category in the store, and audits the deletion", async () => {
    const { id } = await create("Comida");
    await remove(id);
    expect(await w.run("read", (tx) => tx.categories.get(id))).toMatchObject({ name: "Comida", status: "DELETED" });
    expect(await lastAudit()).toMatchObject({
      actorId: OWNER.userId,
      action: "CATEGORY_DELETED",
      entityType: "category",
      entityId: id,
      before: { type: "EXPENSE", name: "Comida", icon: "food", colour: "orange", status: "ACTIVE" },
      after: { status: "DELETED" },
    });
  });

  it("lets the name of a deleted category be used again", async () => {
    const { id } = await create("Comida");
    await deleteCategory(w.world.deps, { ...base(), categoryId: id });
    await expect(create("Comida")).resolves.toBeDefined();
  });

  it("does not find an unknown or deleted category", async () => {
    const { id } = await create("Comida");
    await remove(id);
    for (const categoryId of [id, "6f1a0d8e-9c1b-4f55-8d0f-2b6a3f9c1a77"]) {
      await expect(rename(categoryId, "Ocio")).rejects.toThrow(CategoryNotFoundError);
      await expect(remove(categoryId)).rejects.toThrow(CategoryNotFoundError);
    }
  });

  it("lets neither a viewer nor an archived ledger change a category", async () => {
    const { id } = await create("Comida");
    const viewer = { userId: "viewer" };
    await w.run("write", (tx) => tx.members.add(viewer.userId, "VIEWER"));
    await expect(updateCategory(w.world.deps, { ...base(), actor: viewer, categoryId: id, name: "Ocio", icon: "food", colour: "orange" })).rejects.toThrow(ForbiddenError);
    await expect(deleteCategory(w.world.deps, { ...base(), actor: viewer, categoryId: id })).rejects.toThrow(ForbiddenError);
    await w.run("write", (tx) => tx.ledgers.update({ status: "ARCHIVED" }));
    await expect(rename(id, "Ocio")).rejects.toThrow(LedgerArchivedError);
    await expect(remove(id)).rejects.toThrow(LedgerArchivedError);
    expect(await list()).toMatchObject([{ name: "Comida" }]);
  });
});
