import { beforeEach, describe, expect, it } from "vitest";
import type { CategoryType } from "@/server/application/categories/consts";
import { ForbiddenError, ValidationError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { createCategory } from "@/server/application/use-cases/create-category";
import { listCategories } from "@/server/application/use-cases/list-categories";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";

let w: Awaited<ReturnType<typeof setupPostingWorld>>;
beforeEach(async () => {
  w = await setupPostingWorld();
});

const base = () => ({ ledgerId: w.ledgerId, actor: OWNER });
const create = (name: string, type: CategoryType = "EXPENSE") => createCategory(w.world.deps, { ...base(), type, name, icon: "food", colour: "orange" });
const list = () => listCategories(w.world.deps, base());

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
});
