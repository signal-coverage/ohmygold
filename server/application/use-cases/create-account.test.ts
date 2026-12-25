import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ForbiddenError, IdempotencyConflictError, NotAMemberError, ValidationError } from "@/server/application/errors";
import { OWNER, SEEDED } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { createAccount } from "@/server/application/use-cases/create-account";
import { LedgerArchivedError } from "@/server/domain";

async function setup() {
  const base = await setupPostingWorld();
  const create = (over: Record<string, unknown> = {}, actor = OWNER) =>
    createAccount(base.world.deps, { ledgerId: base.ledgerId, actor, kind: "ASSET", name: "Brokerage", subtype: "BROKERAGE", currency: "USDC", openedAt: "2026-02-01", ...over } as Parameters<typeof createAccount>[1]);
  return { ...base, create };
}

describe("createAccount", () => {
  it("creates an open, non-system account and returns its id", async () => {
    const { create, run } = await setup();
    const { accountId } = await create();
    const account = (await run("read", (tx) => tx.accounts.all())).find((a) => a.id === accountId);
    expect(account).toMatchObject({ name: "Brokerage", kind: "ASSET", currency: "USDC", status: "OPEN", isSystem: false, openedAt: "2026-02-01" });
  });

  it("writes one ACCOUNT_CREATED audit row", async () => {
    const { create, run } = await setup();
    const before = (await run("read", (tx) => tx.audit.all())).length;
    const { accountId } = await create();
    const audit = await run("read", (tx) => tx.audit.all());
    expect(audit).toHaveLength(before + 1);
    expect(audit.at(-1)).toMatchObject({ action: "ACCOUNT_CREATED", entityType: "account", entityId: accountId, actorId: OWNER.userId });
    expect(audit.at(-1)?.after).toMatchObject({ name: "Brokerage", kind: "ASSET", currency: "USDC" });
  });

  it.each(["ASSET", "LIABILITY"])("rejects a %s without a currency", async (kind) => {
    const { create } = await setup();
    await expect(create({ kind, currency: undefined })).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects an unknown currency, a blank name or subtype, and a malformed date, reporting every issue", async () => {
    const { create } = await setup();
    await expect(create({ currency: "XXX" })).rejects.toBeInstanceOf(ValidationError);
    const error = await create({ name: " ", subtype: "", openedAt: "2026-13-40" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).issues.length).toBeGreaterThanOrEqual(3);
  });

  it("accepts an equity account with no currency", async () => {
    const { create } = await setup();
    await expect(create({ kind: "EQUITY", name: "Capital", subtype: "CUSTOM", currency: undefined })).resolves.toHaveProperty("accountId");
  });

  it.each(["INCOME", "EXPENSE"])("refuses an income or an expense account: %s", async (kind) => {
    const { create, run } = await setup();
    const snapshot = () => run("read", async (tx) => ({ accounts: (await tx.accounts.all()).length, audit: (await tx.audit.all()).length }));
    const before = await snapshot();
    const error = await create({ kind, name: "Rent", subtype: "HOUSING", currency: undefined }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).issues).toEqual(["kind: las categorías se gestionan en Categorías"]);
    expect(await snapshot()).toEqual(before);
  });

  describe("parent", () => {
    it("must exist in this ledger and be of the same kind", async () => {
      const { create, run, ids } = await setup();
      const parent = await create({ name: "Broker" });
      const child = await create({ name: "Broker cash", parentId: parent.accountId });
      expect((await run("read", (tx) => tx.accounts.all())).some((a) => a.id === child.accountId)).toBe(true);
      await expect(create({ name: "Orphan", parentId: randomUUID() })).rejects.toBeInstanceOf(ValidationError);
      await expect(create({ kind: "LIABILITY", name: "Mismatch", parentId: ids.cash })).rejects.toBeInstanceOf(ValidationError);
    });

    it("cannot be a system account", async () => {
      const { create, run } = await setup();
      const system = (await run("read", (tx) => tx.accounts.all())).find((a) => a.isSystem && a.kind === "EQUITY")!;
      await expect(create({ kind: "EQUITY", name: "Under system", currency: undefined, parentId: system.id })).rejects.toBeInstanceOf(ValidationError);
    });
  });

  describe("who and when", () => {
    it("forbids a VIEWER and rejects a stranger", async () => {
      const { create, run } = await setup();
      await run("write", (tx) => tx.members.add("viewer", "VIEWER"));
      await expect(create({}, { userId: "viewer" })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(create({}, { userId: "stranger" })).rejects.toBeInstanceOf(NotAMemberError);
    });

    it("lets an EDITOR create accounts", async () => {
      const { create, run } = await setup();
      await run("write", (tx) => tx.members.add("editor", "EDITOR"));
      await expect(create({}, { userId: "editor" })).resolves.toHaveProperty("accountId");
    });

    it("refuses an archived ledger and creates nothing", async () => {
      const { create, run } = await setup();
      const before = (await run("read", (tx) => tx.accounts.all())).length;
      await run("write", (tx) => tx.ledgers.update({ status: "ARCHIVED" }));
      await expect(create()).rejects.toBeInstanceOf(LedgerArchivedError);
      expect((await run("read", (tx) => tx.accounts.all())).length).toBe(before);
    });
  });

  it("does not collide with the seeded names (accounts are not unique by name)", async () => {
    const { create } = await setup();
    await expect(create({ name: SEEDED.cashArs, currency: "ARS", subtype: "CASH" })).resolves.toHaveProperty("accountId");
  });

  describe("client-chosen ids (R15)", () => {
    it("creates the account under the given id and replays it without writing", async () => {
      const { create, run } = await setup();
      const accountId = randomUUID();
      expect(await create({ accountId })).toEqual({ accountId, replayed: false });
      const audit = (await run("read", (tx) => tx.audit.all())).length;
      const accounts = (await run("read", (tx) => tx.accounts.all())).length;
      expect(await create({ accountId })).toEqual({ accountId, replayed: true });
      expect((await run("read", (tx) => tx.audit.all())).length).toBe(audit);
      expect((await run("read", (tx) => tx.accounts.all())).length).toBe(accounts);
    });

    it("conflicts when the id is reused for a different account", async () => {
      const { create } = await setup();
      const accountId = randomUUID();
      await create({ accountId });
      await expect(create({ accountId, name: "Other name" })).rejects.toBeInstanceOf(IdempotencyConflictError);
      await expect(create({ accountId, currency: "ARS" })).rejects.toBeInstanceOf(IdempotencyConflictError);
    });

    it("conflicts when the id belongs to a system account or to another ledger", async () => {
      const { create, run, world } = await setup();
      const systemId = (await run("read", (tx) => tx.accounts.all())).find((a) => a.isSystem)!.id;
      await expect(create({ accountId: systemId })).rejects.toBeInstanceOf(IdempotencyConflictError);
      const other = await world.seed({ userId: "u2" });
      const foreign = await createAccount(world.deps, { ledgerId: other.ledgerId, actor: other.actor, kind: "ASSET", name: "Brokerage", subtype: "BROKERAGE", currency: "USDC", openedAt: "2026-02-01" });
      await expect(create({ accountId: foreign.accountId })).rejects.toBeInstanceOf(IdempotencyConflictError);
    });

    it("rejects an id that is not a UUID", async () => {
      const { create } = await setup();
      await expect(create({ accountId: "not-a-uuid" })).rejects.toBeInstanceOf(ValidationError);
    });
  });
});
