import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ForbiddenError, IdempotencyConflictError, NotAMemberError, ValidationError } from "@/server/application/errors";
import type { LedgerTx, UnitOfWork } from "@/server/application/ports";
import { OWNER } from "@/server/application/testing/fixtures";
import { FILE_HASH, setupRichLedger } from "@/server/application/testing/rich-ledger";
import { archiveLedger } from "@/server/application/use-cases/archive-ledger";
import { exportLedger } from "@/server/application/use-cases/export-ledger";
import { importAndReplace } from "@/server/application/use-cases/replace-ledger";
import { WorkbookError } from "@/server/application/workbook/errors";
import { LedgerArchivedError } from "@/server/domain";

async function setup() {
  const rich = await setupRichLedger();
  const { world, data, ledgerId: old } = rich;
  const expectedLastSeq = String(data.operations.length);
  const ledgerId = randomUUID();
  const doReplace = (over: Partial<Parameters<typeof importAndReplace>[1]> = {}, deps = world.deps) =>
    importAndReplace(deps, { actor: OWNER, data, fileHash: FILE_HASH, name: "Copy", ledgerId, replace: { ledgerId: old, expectedLastSeq }, confirm: true, ...over });
  const inLedger = <T>(id: string, fn: (tx: LedgerTx) => Promise<T>) => world.unitOfWork.run({ ledgerId: id, actor: OWNER, mode: "read" }, fn);
  const statusOf = (id: string) => inLedger(id, async (tx) => (await tx.ledgers.get())!.status);
  const auditOf = (id: string, action: string) => inLedger(id, async (tx) => (await tx.audit.all()).filter((a) => a.action === action));
  const ledgers = () => [...world.state.ledgers.keys()];
  return { ...rich, old, ledgerId, expectedLastSeq, doReplace, statusOf, auditOf, ledgers };
}

describe("importAndReplace", () => {
  it("imports into a new ledger, archives the old one, and both can still be read", async () => {
    const { doReplace, ledgerId, old, statusOf, auditOf, world, data } = await setup();
    expect(await doReplace()).toEqual({ ledgerId, archivedLedgerId: old, replaced: true });
    expect([await statusOf(old), await statusOf(ledgerId)]).toEqual(["ARCHIVED", "ACTIVE"]);
    for (const id of [old, ledgerId]) expect((await exportLedger(world.deps, { ledgerId: id, actor: OWNER })).data.operations).toHaveLength(data.operations.length);
    expect(await auditOf(old, "LEDGER_REPLACED")).toMatchObject([
      { actorId: "u1", entityType: "ledger", entityId: old, before: { status: "ACTIVE" }, after: { status: "ARCHIVED", replacedBy: ledgerId, fileHash: FILE_HASH } },
    ]);
  });

  it("does not archive a ledger that changed since the preview; the new ledger stays", async () => {
    const { doReplace, ledgerId, old, statusOf, auditOf, post, commands } = await setup();
    await post(commands.adjustment({ effectiveAt: "2026-03-12T12:00:00.000Z" }));
    expect(await doReplace()).toEqual({ ledgerId, replaced: false });
    expect([await statusOf(old), await statusOf(ledgerId)]).toEqual(["ACTIVE", "ACTIVE"]);
    expect(await auditOf(old, "LEDGER_REPLACED")).toEqual([]);
  });

  it("does the same thing once when it is sent twice", async () => {
    const { doReplace, statusOf, auditOf, old, ledgers } = await setup();
    const first = await doReplace();
    const before = ledgers();
    expect(await doReplace()).toEqual(first);
    expect(ledgers()).toEqual(before);
    expect(await statusOf(old)).toBe("ARCHIVED");
    expect(await auditOf(old, "LEDGER_REPLACED")).toHaveLength(1);
  });

  it("finishes on a retry when the first attempt stopped between the import and the archiving", async () => {
    const { doReplace, statusOf, old, ledgerId, world } = await setup();
    const uow: UnitOfWork = {
      ...world.unitOfWork,
      run: (scope, fn, opts) => (scope.mode === "write" ? Promise.reject(new Error("connection lost")) : world.unitOfWork.run(scope, fn, opts)),
    };
    await expect(doReplace({}, { ...world.deps, uow })).rejects.toThrow("connection lost");
    expect([await statusOf(old), await statusOf(ledgerId)]).toEqual(["ACTIVE", "ACTIVE"]);
    expect(await doReplace()).toEqual({ ledgerId, archivedLedgerId: old, replaced: true });
  });

  it("does not claim a ledger somebody archived while the file was being imported", async () => {
    const { doReplace, ledgerId, old, auditOf, world } = await setup();
    const uow: UnitOfWork = {
      ...world.unitOfWork,
      run: async (scope, fn, opts) => {
        const result = await world.unitOfWork.run(scope, fn, opts);
        if (scope.mode === "create") await archiveLedger(world.deps, { ledgerId: old, actor: OWNER });
        return result;
      },
    };
    expect(await doReplace({}, { ...world.deps, uow })).toEqual({ ledgerId, replaced: false });
    expect(await auditOf(old, "LEDGER_REPLACED")).toEqual([]);
  });

  describe("imports nothing when", () => {
    it.each([
      ["it is not confirmed", { confirm: false }],
      ["the expected sequence is not a number", { replace: { ledgerId: randomUUID(), expectedLastSeq: "x" } }],
      ["the old ledger is not an id", { replace: { ledgerId: "x", expectedLastSeq: "1" } }],
    ])("%s", async (_title, over) => {
      const { doReplace, ledgers } = await setup();
      const before = ledgers();
      await expect(doReplace(over)).rejects.toBeInstanceOf(ValidationError);
      expect(ledgers()).toEqual(before);
    });

    it("a ledger would replace itself", async () => {
      const { doReplace, old, expectedLastSeq, statusOf } = await setup();
      await expect(doReplace({ ledgerId: old, replace: { ledgerId: old, expectedLastSeq } })).rejects.toBeInstanceOf(ValidationError);
      expect(await statusOf(old)).toBe("ACTIVE");
    });

    it("the actor does not own the old ledger", async () => {
      const { doReplace, run, ledgers, old, statusOf } = await setup();
      await run("write", (tx) => tx.members.add("editor", "EDITOR"));
      const before = ledgers();
      await expect(doReplace({ actor: { userId: "editor" } })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(doReplace({ actor: { userId: "stranger" } })).rejects.toBeInstanceOf(NotAMemberError);
      expect(ledgers()).toEqual(before);
      expect(await statusOf(old)).toBe("ACTIVE");
    });

    it("the old ledger is archived already", async () => {
      const { doReplace, ledgers, old, world } = await setup();
      await archiveLedger(world.deps, { ledgerId: old, actor: OWNER });
      const before = ledgers();
      await expect(doReplace()).rejects.toBeInstanceOf(LedgerArchivedError);
      expect(ledgers()).toEqual(before);
    });

    it("the file is wrong", async () => {
      const { doReplace, ledgers, old, data, statusOf } = await setup();
      const before = ledgers();
      const tampered = structuredClone(data);
      tampered.journal[0]!.native = "1";
      await expect(doReplace({ data: tampered })).rejects.toBeInstanceOf(WorkbookError);
      expect(ledgers()).toEqual(before);
      expect(await statusOf(old)).toBe("ACTIVE");
    });

    it("the new id already belongs to another import", async () => {
      const { doReplace, old, statusOf } = await setup();
      await doReplace({ replace: { ledgerId: old, expectedLastSeq: "1" } });
      await expect(doReplace({ fileHash: "cd".repeat(32) })).rejects.toBeInstanceOf(IdempotencyConflictError);
      expect(await statusOf(old)).toBe("ACTIVE");
    });
  });
});
