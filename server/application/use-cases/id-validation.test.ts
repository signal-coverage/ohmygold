import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { closeAccount } from "@/server/application/use-cases/close-account";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { createAccount } from "@/server/application/use-cases/create-account";
import { declareBalanceAssertion } from "@/server/application/use-cases/declare-balance-assertion";
import { getAccountStatement } from "@/server/application/use-cases/get-account-statement";
import { getJournal } from "@/server/application/use-cases/get-journal";
import { postOperation } from "@/server/application/use-cases/post-operation";
import { reopenAccount } from "@/server/application/use-cases/reopen-account";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { addExchangeRate } from "@/server/application/use-cases/add-exchange-rate";
import { assignCategory } from "@/server/application/use-cases/assign-category";
import { deleteCategory } from "@/server/application/use-cases/delete-category";
import { updateCategory } from "@/server/application/use-cases/update-category";

/** A malformed id must be a clean ValidationError, never a database type error surfacing as a 500. */
describe("id validation", () => {
  it("rejects a non-UUID operation or account id in every use case that takes one", async () => {
    const { world, ledgerId, ids, commands } = await setupPostingWorld();
    const base = { ledgerId, actor: OWNER };
    const bad = "not-a-uuid";
    const cases: [string, () => Promise<unknown>][] = [
      ["reverseOperation", () => reverseOperation(world.deps, { ...base, operationId: bad, idempotencyKey: "k", reason: "r" })],
      ["correctOperation", () => correctOperation(world.deps, { ...base, operationId: bad, reason: "r", replacement: commands.opening() })],
      ["closeAccount", () => closeAccount(world.deps, { ...base, accountId: bad })],
      ["reopenAccount", () => reopenAccount(world.deps, { ...base, accountId: bad })],
      ["declareBalanceAssertion", () => declareBalanceAssertion(world.deps, { ...base, accountId: bad, asOf: new Date(), nativeAmount: "1" })],
      ["createAccount parentId", () => createAccount(world.deps, { ...base, kind: "ASSET", name: "X", subtype: "X", currency: "ARS", openedAt: "2026-01-01", parentId: bad })],
      ["addExchangeRate supersedesId", () => addExchangeRate(world.deps, { ...base, base: "BTC", quote: "ARS", rate: "1", effectiveAt: new Date(), source: "MANUAL", sourceType: "MANUAL", supersedesId: bad })],
      ["postOperation accountId", () => postOperation(world.deps, { ...base, command: commands.opening({ accountId: bad }) })],
      ["postOperation line accountId", () => postOperation(world.deps, { ...base, command: commands.expenseArs("1", { lines: [{ accountId: bad, amount: { currency: "ARS", amount: "1" } }] }) })],
      ["getAccountStatement", () => getAccountStatement(world.deps, { ...base, accountId: bad })],
      ["getJournal", () => getJournal(world.deps, { ...base, accountId: bad })],
      ["getJournal categoryId", () => getJournal(world.deps, { ...base, categoryId: bad })],
      ["postOperation categoryId", () => postOperation(world.deps, { ...base, command: commands.expenseArs("1"), categoryId: bad })],
      ["assignCategory operationId", () => assignCategory(world.deps, { ...base, operationId: bad, categoryId: randomUUID() })],
      ["assignCategory categoryId", () => assignCategory(world.deps, { ...base, operationId: randomUUID(), categoryId: bad })],
      ["updateCategory", () => updateCategory(world.deps, { ...base, categoryId: bad, name: "X", icon: "food", colour: "orange" })],
      ["deleteCategory", () => deleteCategory(world.deps, { ...base, categoryId: bad })],
    ];
    for (const [name, run] of cases) await expect(run(), name).rejects.toBeInstanceOf(ValidationError);
    // a well-formed id that does not exist is a different error (not found), not a validation error
    await expect(closeAccount(world.deps, { ...base, accountId: randomUUID() })).rejects.not.toBeInstanceOf(ValidationError);
    expect(ids.cash).toMatch(/^[0-9a-f-]{36}$/);
  });
});
