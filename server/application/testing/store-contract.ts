import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toChainRows } from "@/server/application/audit";
import { ForbiddenError, IdempotencyConflictError, NotAMemberError, StoreInvariantError } from "@/server/application/errors";
import type { Actor, LedgerTx, UnitOfWork } from "@/server/application/ports";
import { SYSTEM_ACCOUNT_SPECS, SYSTEM_KEYS } from "@/server/application/system-keys";
import { OWNER, SEEDED, newEntry, newOperation } from "@/server/application/testing/fixtures";
import { GENESIS_HASH, d, newLot, verifyChain } from "@/server/domain";
import { ARS, USDC } from "@/server/domain/testing/fixtures";

export interface StoreHarness {
  unitOfWork: UnitOfWork;
  /** A ledger with `SEEDED` accounts and the system accounts, owned by `u1` (see `seedLedgerVia`). */
  seedLedger(): Promise<{ ledgerId: string; actor: Actor }>;
  close(): Promise<void>;
}

/** `core`: ledger, members, currencies, accounts, rates. `journal`: operations, entries, lots, audit, assertions. */
export type ContractPart = "core" | "journal";

const D1 = new Date("2026-03-10T12:00:00.000Z");
const D2 = new Date("2026-03-12T12:00:00.000Z");

/**
 * The behavior every `LedgerTx` implementation must have. It runs against the in-memory store and against Prisma,
 * so the fake used by the use case tests cannot drift from the real thing.
 */
export function runStoreContract(name: string, factory: () => Promise<StoreHarness>, parts: readonly ContractPart[] = ["core", "journal"]): void {
  describe(`store contract: ${name}`, () => {
    let harness: StoreHarness;
    let ledgerId: string;
    let actor: Actor;

    beforeEach(async () => {
      harness = await factory();
      ({ ledgerId, actor } = await harness.seedLedger());
    });
    afterEach(() => harness.close());

    const run = <T>(mode: "read" | "write", fn: (tx: LedgerTx) => Promise<T>, as: Actor = actor) =>
      harness.unitOfWork.run({ ledgerId, actor: as, mode }, fn);
    const write = <T>(fn: (tx: LedgerTx) => Promise<T>) => run("write", fn);
    const read = <T>(fn: (tx: LedgerTx) => Promise<T>) => run("read", fn);
    const accountId = async (tx: LedgerTx, accountName: string) => {
      const found = (await tx.accounts.all()).find((a) => a.name === accountName);
      if (!found) throw new Error(`seed account ${accountName} missing`);
      return found.id;
    };

    if (parts.includes("core")) {
      describe("ledger", () => {
        it("reads the seeded ledger", async () => {
          const ledger = await read((tx) => tx.ledgers.get());
          expect(ledger).toMatchObject({ id: ledgerId, name: "Test ledger", status: "ACTIVE", lastSeq: 0, defaultRateSource: "MANUAL", rateMaxAgeDays: 7 });
          expect(ledger?.functional).toMatchObject({ code: "ARS", kind: "FIAT", scale: 2 });
          expect(ledger?.lockedThrough).toBeUndefined();
        });

        it("updates the ledger and clears the lock with null", async () => {
          await write((tx) => tx.ledgers.update({ lockedThrough: "2026-02-28", name: "Renamed", rateMaxAgeDays: 3, defaultRateSource: "BNA" }));
          expect(await read((tx) => tx.ledgers.get())).toMatchObject({ lockedThrough: "2026-02-28", name: "Renamed", rateMaxAgeDays: 3, defaultRateSource: "BNA" });
          await write((tx) => tx.ledgers.update({ lockedThrough: null, status: "ARCHIVED" }));
          const after = await read((tx) => tx.ledgers.get());
          expect(after?.lockedThrough).toBeUndefined();
          expect(after?.status).toBe("ARCHIVED");
        });

        it("finds no ledger for an id that was never created", async () => {
          const other = randomUUID();
          const found = await harness.unitOfWork.run({ ledgerId: other, actor, mode: "create" }, (tx) => tx.ledgers.get());
          expect(found).toBeNull();
        });

        it("moves lastSeq by exactly one per bump", async () => {
          const seen = await write(async (tx) => [await tx.ledgers.bumpSeq(), await tx.ledgers.bumpSeq(), await tx.ledgers.bumpSeq()]);
          expect(seen).toEqual([1, 2, 3]);
          expect((await read((tx) => tx.ledgers.get()))?.lastSeq).toBe(3);
        });

        it("never repeats a seq across concurrent write runs", async () => {
          const burst = () =>
            write(async (tx) => {
              const seqs: number[] = [];
              for (let i = 0; i < 5; i++) seqs.push(await tx.ledgers.bumpSeq());
              return seqs;
            });
          const [a, b] = await Promise.all([burst(), burst()]);
          expect([...a, ...b].sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
          expect((await read((tx) => tx.ledgers.get()))?.lastSeq).toBe(10);
        });

        it("rolls back every write of a run that throws", async () => {
          await expect(
            write(async (tx) => {
              await tx.ledgers.bumpSeq();
              await tx.accounts.create({ id: randomUUID(), kind: "EXPENSE", name: "Ghost", subtype: "X", openedAt: "2026-01-01" });
              throw new Error("boom");
            }),
          ).rejects.toThrow("boom");
          expect((await read((tx) => tx.ledgers.get()))?.lastSeq).toBe(0);
          expect((await read((tx) => tx.accounts.all())).some((a) => a.name === "Ghost")).toBe(false);
        });
      });

      describe("dry runs", () => {
        const dry = <T>(mode: "read" | "write", fn: (tx: LedgerTx) => Promise<T>) => harness.unitOfWork.run({ ledgerId, actor, mode }, fn, { dryRun: true });

        it("returns what the callback returns, which sees its own writes, and keeps nothing", async () => {
          const before = await read(async (tx) => ({ ledger: await tx.ledgers.get(), accounts: await tx.accounts.info(), rates: await tx.rates.all(), audit: await tx.audit.all() }));
          const inside = await dry("write", async (tx) => {
            await tx.ledgers.update({ name: "Never" });
            await tx.ledgers.bumpSeq();
            await tx.accounts.create({ id: randomUUID(), kind: "EXPENSE", name: "Ghost", subtype: "X", openedAt: "2026-01-01" });
            await tx.rates.add({ id: randomUUID(), base: "USDC", quote: "ARS", rate: d("1"), effectiveAt: D1, source: "MANUAL", sourceType: "MANUAL" });
            await tx.audit.append({ actorId: actor.userId, action: "TEST", entityType: "thing", entityId: "x" });
            return { ledger: await tx.ledgers.get(), ghosts: (await tx.accounts.all()).filter((a) => a.name === "Ghost").length };
          });
          expect(inside).toMatchObject({ ledger: { name: "Never", lastSeq: 1 }, ghosts: 1 });
          const after = await read(async (tx) => ({ ledger: await tx.ledgers.get(), accounts: await tx.accounts.info(), rates: await tx.rates.all(), audit: await tx.audit.all() }));
          expect(after).toEqual(before);
        });

        it("leaves no ledger behind when the run created one", async () => {
          const other = randomUUID();
          const seen = await harness.unitOfWork.run(
            { ledgerId: other, actor, mode: "create" },
            async (tx) => {
              await tx.ledgers.create({ id: other, name: "Draft", functionalCurrency: "ARS" });
              await tx.members.add(actor.userId, "OWNER");
              return (await tx.ledgers.get())?.name;
            },
            { dryRun: true },
          );
          expect(seen).toBe("Draft");
          expect(await harness.unitOfWork.run({ ledgerId: other, actor, mode: "create" }, (tx) => tx.ledgers.get())).toBeNull();
          expect((await harness.unitOfWork.listLedgers(actor)).some((l) => l.id === other)).toBe(false);
        });

        it("propagates the error of a callback exactly like a real run", async () => {
          const failure = new Error("boom");
          await expect(
            dry("write", async (tx) => {
              await tx.ledgers.bumpSeq();
              throw failure;
            }),
          ).rejects.toBe(failure);
          const stranger: Actor = { userId: "stranger" };
          await expect(harness.unitOfWork.run({ ledgerId, actor: stranger, mode: "write" }, async () => "never", { dryRun: true })).rejects.toBeInstanceOf(NotAMemberError);
          expect((await read((tx) => tx.ledgers.get()))?.lastSeq).toBe(0);
        });
      });

      describe("imports", () => {
        const record = (over: { fileHash?: string; resultingLedgerId?: string } = {}) => ({
          id: randomUUID(),
          exportCode: "EXPORT-1",
          fileHash: randomUUID(),
          importedAt: D1,
          resultingLedgerId: ledgerId,
          createdBy: actor.userId,
          ...over,
        });

        it("remembers which export a ledger came from", async () => {
          const other = randomUUID();
          const scope = { ledgerId: other, actor, mode: "create" } as const;
          await harness.unitOfWork.run(scope, async (tx) => {
            await tx.ledgers.create({ id: other, name: "Copy", functionalCurrency: "ARS", sourceExportCode: "EXPORT-1" });
            await tx.members.add(actor.userId, "OWNER");
          });
          expect((await harness.unitOfWork.run({ ...scope, mode: "read" }, (tx) => tx.ledgers.get()))?.sourceExportCode).toBe("EXPORT-1");
          expect((await read((tx) => tx.ledgers.get()))?.sourceExportCode).toBeUndefined();
        });

        it("finds an import by file hash from any ledger scope of a member, oldest first", async () => {
          const fileHash = randomUUID();
          const second = await harness.seedLedger();
          const later = { ...record({ fileHash, resultingLedgerId: second.ledgerId }), importedAt: D2 };
          const first = record({ fileHash });
          await harness.unitOfWork.run({ ledgerId: second.ledgerId, actor: second.actor, mode: "write" }, (tx) => tx.imports.add(later));
          await write((tx) => tx.imports.add(first));
          await write((tx) => tx.imports.add(record()));
          expect(await read((tx) => tx.imports.byFileHash(fileHash))).toEqual([first, later]);
          // An import runs in the scope of a ledger that does not exist yet.
          expect(await harness.unitOfWork.run({ ledgerId: randomUUID(), actor, mode: "create" }, (tx) => tx.imports.byFileHash(fileHash))).toEqual([first, later]);
          expect(await read((tx) => tx.imports.byFileHash("unknown"))).toEqual([]);
        });

        it("lists the imports of the scope's ledger only, oldest first", async () => {
          const second = await harness.seedLedger();
          await harness.unitOfWork.run({ ledgerId: second.ledgerId, actor: second.actor, mode: "write" }, (tx) => tx.imports.add(record({ resultingLedgerId: second.ledgerId })));
          const later = { ...record(), importedAt: D2 };
          const first = record();
          await write((tx) => tx.imports.add(later));
          await write((tx) => tx.imports.add(first));
          expect(await read((tx) => tx.imports.list())).toEqual([first, later]);
        });

        it("hides the record from somebody who is not a member of the resulting ledger", async () => {
          const mine = record();
          await write((tx) => tx.imports.add(mine));
          const stranger: Actor = { userId: `stranger-${randomUUID()}` };
          expect(await harness.unitOfWork.run({ ledgerId: randomUUID(), actor: stranger, mode: "create" }, (tx) => tx.imports.byFileHash(mine.fileHash))).toEqual([]);
        });

        it("refuses a record for another ledger than the one in scope", async () => {
          const other = await harness.seedLedger();
          await expect(write((tx) => tx.imports.add(record({ resultingLedgerId: other.ledgerId })))).rejects.toThrow();
        });
      });

      describe("membership", () => {
        it("lets any member read, OWNER and EDITOR write, and refuses a VIEWER write", async () => {
          await write(async (tx) => {
            await tx.members.add("viewer", "VIEWER");
            await tx.members.add("editor", "EDITOR");
          });
          const viewer: Actor = { userId: "viewer" };
          const editor: Actor = { userId: "editor" };
          expect(await run("read", (tx) => tx.members.get("viewer"), viewer)).toEqual({ role: "VIEWER" });
          expect(await run("write", (tx) => tx.members.get("editor"), editor)).toEqual({ role: "EDITOR" });
          expect(await read((tx) => tx.members.get(OWNER.userId))).toEqual({ role: "OWNER" });
          await expect(run("write", (tx) => tx.ledgers.bumpSeq(), viewer)).rejects.toBeInstanceOf(ForbiddenError);
          expect((await read((tx) => tx.ledgers.get()))?.lastSeq).toBe(0);
        });

        it("rejects an actor who is not a member, in both modes", async () => {
          const stranger: Actor = { userId: "stranger" };
          await expect(run("read", (tx) => tx.ledgers.get(), stranger)).rejects.toBeInstanceOf(NotAMemberError);
          await expect(run("write", (tx) => tx.ledgers.bumpSeq(), stranger)).rejects.toBeInstanceOf(NotAMemberError);
        });

        it("lists the ledgers an actor belongs to with their role, and nothing for a stranger", async () => {
          const second = await harness.seedLedger();
          // The database may hold ledgers from other tests, so look at this test's ledgers and at users nobody else uses.
          const viewerId = `viewer-${randomUUID()}`;
          await write((tx) => tx.members.add(viewerId, "VIEWER"));
          await write((tx) => tx.ledgers.update({ status: "ARCHIVED", lockedThrough: "2026-02-28" }));
          const mine = (await harness.unitOfWork.listLedgers(actor)).filter((l) => [ledgerId, second.ledgerId].includes(l.id));
          expect(mine.map((l) => l.id).sort()).toEqual([ledgerId, second.ledgerId].sort());
          expect(mine.find((l) => l.id === ledgerId)).toEqual({ id: ledgerId, name: "Test ledger", functionalCurrency: "ARS", status: "ARCHIVED", role: "OWNER", lockedThrough: "2026-02-28" });
          expect(mine.find((l) => l.id === second.ledgerId)).toMatchObject({ status: "ACTIVE", role: "OWNER" });
          expect(mine.find((l) => l.id === second.ledgerId)?.lockedThrough).toBeUndefined();
          expect(await harness.unitOfWork.listLedgers({ userId: viewerId })).toEqual([expect.objectContaining({ id: ledgerId, role: "VIEWER" })]);
          expect(await harness.unitOfWork.listLedgers({ userId: `stranger-${randomUUID()}` })).toEqual([]);
        });

        it("rejects adding the same member twice", async () => {
          await expect(write((tx) => tx.members.add(OWNER.userId, "EDITOR"))).rejects.toThrow();
        });
      });

      describe("currencies", () => {
        it("lists the system catalog with scales", async () => {
          const all = await read((tx) => tx.currencies.all());
          const byCode = new Map(all.map((c) => [c.code, c]));
          expect(byCode.get("ARS")).toMatchObject({ kind: "FIAT", scale: 2 });
          expect(byCode.get("USDC")).toMatchObject({ kind: "CRYPTO", scale: 6 });
          expect(byCode.get("BTC")).toMatchObject({ kind: "CRYPTO", scale: 8 });
          expect(byCode.get("ETH")).toMatchObject({ kind: "CRYPTO", scale: 18 });
        });

        it("resolves a code to an id and rejects an unknown code", async () => {
          expect((await read((tx) => tx.currencies.idOf("USDC"))).length).toBeGreaterThan(0);
          await expect(read((tx) => tx.currencies.idOf("NOPE"))).rejects.toThrow();
        });
      });

      describe("accounts", () => {
        it("creates an account and reads it back with its currency code", async () => {
          const id = randomUUID();
          const created = await write((tx) => tx.accounts.create({ id, kind: "ASSET", name: "Savings", subtype: "BANK", currency: "USDC", openedAt: "2026-02-01" }));
          expect(created).toMatchObject({ id, kind: "ASSET", name: "Savings", currency: "USDC", status: "OPEN", openedAt: "2026-02-01", isSystem: false, ledgerId });
          expect((await read((tx) => tx.accounts.all())).find((a) => a.id === id)).toEqual(created);
        });

        it("refuses an account id that is already taken, here or in another ledger (R15)", async () => {
          const id = randomUUID();
          const account = { id, kind: "ASSET", name: "Shared id", subtype: "BANK", currency: "ARS", openedAt: "2026-02-01" } as const;
          const other = await harness.seedLedger();
          await harness.unitOfWork.run({ ledgerId: other.ledgerId, actor: other.actor, mode: "write" }, (tx) => tx.accounts.create(account));
          await expect(write((tx) => tx.accounts.create(account))).rejects.toBeInstanceOf(IdempotencyConflictError);
          await expect(harness.unitOfWork.run({ ledgerId: other.ledgerId, actor: other.actor, mode: "write" }, (tx) => tx.accounts.create(account))).rejects.toBeInstanceOf(IdempotencyConflictError);
        });

        it("rejects a currency account without a currency, an unknown currency and a duplicate system key", async () => {
          const bad = [
            { kind: "ASSET", name: "No currency", subtype: "BANK" },
            { kind: "ASSET", name: "Odd currency", subtype: "BANK", currency: "NOPE" },
            { kind: "EXPENSE", name: "Second difference", subtype: "SYSTEM", systemKey: SYSTEM_KEYS.unreconciledDifference },
          ] as const;
          for (const account of bad) {
            await expect(write((tx) => tx.accounts.create({ id: randomUUID(), openedAt: "2026-01-01", ...account }))).rejects.toThrow();
          }
        });

        it("flags system accounts and maps every system key to its account", async () => {
          const keys = await read((tx) => tx.accounts.systemKeys());
          for (const { key } of SYSTEM_ACCOUNT_SPECS) expect(keys.has(key), key).toBe(true);
          const accounts = await read((tx) => tx.accounts.all());
          const difference = accounts.find((a) => a.id === keys.get(SYSTEM_KEYS.unreconciledDifference));
          expect(difference).toMatchObject({ isSystem: true, kind: "EXPENSE" });
          expect(accounts.find((a) => a.name === SEEDED.cashArs)?.isSystem).toBe(false);
        });

        it("closes, reopens and renames an account", async () => {
          const id = await read((tx) => accountId(tx, SEEDED.food));
          await write((tx) => tx.accounts.update(id, { status: "CLOSED", name: "Groceries" }));
          expect((await read((tx) => tx.accounts.all())).find((a) => a.id === id)).toMatchObject({ status: "CLOSED", name: "Groceries" });
          await write((tx) => tx.accounts.update(id, { status: "OPEN" }));
          expect((await read((tx) => tx.accounts.all())).find((a) => a.id === id)?.status).toBe("OPEN");
        });
      });

      describe("categories", () => {
        const food = { id: randomUUID(), type: "EXPENSE" as const, name: "Comida", icon: "food" as const, colour: "orange" as const };

        it("stores a category, changes it and keeps it once deleted", async () => {
          await write((tx) => tx.categories.create(food));
          expect(await read((tx) => tx.categories.all())).toEqual([{ ...food, status: "ACTIVE" }]);
          await write((tx) => tx.categories.update(food.id, { name: "Super", status: "DELETED" }));
          expect(await read((tx) => tx.categories.get(food.id))).toEqual({ ...food, name: "Super", status: "DELETED" });
          expect(await read((tx) => tx.categories.get(randomUUID()))).toBeNull();
        });

        it("refuses to change a category that does not exist", async () => {
          await expect(write((tx) => tx.categories.update(randomUUID(), { name: "Ghost" }))).rejects.toBeInstanceOf(StoreInvariantError);
        });
      });

      describe("rates", () => {
        const rate = (over: { id?: string; base?: string; quote?: string; rate: string; at: Date; supersedesId?: string }) => ({
          id: over.id ?? randomUUID(),
          base: over.base ?? "USDC",
          quote: over.quote ?? "ARS",
          rate: d(over.rate),
          effectiveAt: over.at,
          source: "MANUAL",
          sourceType: "MANUAL" as const,
          ...(over.supersedesId && { supersedesId: over.supersedesId }),
        });

        it("returns only rates effective at or before the instant, in either direction", async () => {
          const early = rate({ rate: "1000", at: new Date("2026-03-01T00:00:00.000Z") });
          const inverse = rate({ base: "ARS", quote: "USDC", rate: "0.001", at: new Date("2026-03-05T00:00:00.000Z") });
          const later = rate({ rate: "1300", at: new Date("2026-03-20T00:00:00.000Z") });
          const otherPair = rate({ base: "USD", quote: "ARS", rate: "1100", at: new Date("2026-03-02T00:00:00.000Z") });
          await write(async (tx) => {
            for (const r of [early, inverse, later, otherPair]) await tx.rates.add(r);
          });
          const found = await read((tx) => tx.rates.candidates("USDC", "ARS", new Date("2026-03-10T00:00:00.000Z")));
          expect(found.map((r) => r.id).sort()).toEqual([early.id, inverse.id].sort());
          const exactly = await read((tx) => tx.rates.candidates("USDC", "ARS", early.effectiveAt));
          expect(exactly.map((r) => r.id)).toEqual([early.id]);
        });

        it("keeps superseded rates among the candidates so the lookup can discard them", async () => {
          const original = rate({ rate: "1000", at: new Date("2026-03-01T00:00:00.000Z") });
          const correction = rate({ rate: "1010", at: new Date("2026-03-01T00:00:00.000Z"), supersedesId: original.id });
          await write(async (tx) => {
            await tx.rates.add(original);
            await tx.rates.add(correction);
          });
          const found = await read((tx) => tx.rates.candidates("USDC", "ARS", new Date("2026-03-10T00:00:00.000Z")));
          expect(found.map((r) => r.id).sort()).toEqual([original.id, correction.id].sort());
          expect(found.find((r) => r.id === correction.id)?.supersedesId).toBe(original.id);
        });

        it("returns the stored rate exactly, with its creation time", async () => {
          const added = await write((tx) => tx.rates.add(rate({ rate: "1234.567890123456789", at: D1 })));
          expect(added.rate.toFixed()).toBe("1234.567890123456789");
          expect(added).toMatchObject({ base: "USDC", quote: "ARS", source: "MANUAL", sourceType: "MANUAL" });
          expect(added.createdAt).toBeInstanceOf(Date);
        });

        it("refuses a rate id that is already taken, here or in another ledger (R15)", async () => {
          const taken = rate({ rate: "1000", at: D1 });
          const other = await harness.seedLedger();
          await harness.unitOfWork.run({ ledgerId: other.ledgerId, actor: other.actor, mode: "write" }, (tx) => tx.rates.add(taken));
          await expect(write((tx) => tx.rates.add(taken))).rejects.toBeInstanceOf(IdempotencyConflictError);
          await expect(harness.unitOfWork.run({ ledgerId: other.ledgerId, actor: other.actor, mode: "write" }, (tx) => tx.rates.add(taken))).rejects.toBeInstanceOf(IdempotencyConflictError);
        });

        it("rejects a rate that supersedes an unknown rate", async () => {
          await expect(write((tx) => tx.rates.add(rate({ rate: "1", at: D1, supersedesId: randomUUID() })))).rejects.toThrow();
        });
      });

      describe("read ports", () => {
        const newRate = (over: { rate: string; at: Date; supersedesId?: string }) => ({
          id: randomUUID(),
          base: "USDC",
          quote: "ARS",
          rate: d(over.rate),
          effectiveAt: over.at,
          source: "MANUAL",
          sourceType: "MANUAL" as const,
          ...(over.supersedesId && { supersedesId: over.supersedesId }),
        });

        it("lists accounts with their subtype, parent and system key, ordered by name", async () => {
          const parentId = randomUUID();
          await write(async (tx) => {
            await tx.accounts.create({ id: parentId, kind: "EXPENSE", name: "Home", subtype: "HOME", openedAt: "2026-01-01" });
            await tx.accounts.create({ id: randomUUID(), kind: "EXPENSE", name: "Rent", subtype: "RENT", parentId, openedAt: "2026-01-01" });
          });
          const info = await read((tx) => tx.accounts.info());
          expect(info.find((a) => a.name === "Rent")).toMatchObject({ subtype: "RENT", parentId, isSystem: false, kind: "EXPENSE", status: "OPEN" });
          expect(info.find((a) => a.name === "Home")).toMatchObject({ subtype: "HOME", isSystem: false });
          expect(info.find((a) => a.name === "Home")?.parentId).toBeUndefined();
          expect(info.find((a) => a.systemKey === SYSTEM_KEYS.unreconciledDifference)).toMatchObject({ isSystem: true, kind: "EXPENSE" });
          expect(info.find((a) => a.name === SEEDED.cashArs)?.systemKey).toBeUndefined();
          const names = info.map((a) => a.name);
          expect(names).toEqual([...names].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)));
          expect(info.map((a) => a.id).sort()).toEqual((await read((tx) => tx.accounts.all())).map((a) => a.id).sort());
        });

        it("lists every rate, superseded ones included, oldest first", async () => {
          const original = newRate({ rate: "1000", at: new Date("2026-03-01T00:00:00.000Z") });
          const correction = newRate({ rate: "1010", at: new Date("2026-03-01T00:00:00.000Z"), supersedesId: original.id });
          const later = newRate({ rate: "1100", at: new Date("2026-03-05T00:00:00.000Z") });
          await write(async (tx) => {
            await tx.rates.add(later);
            await tx.rates.add(original);
            await tx.rates.add(correction);
          });
          const all = await read((tx) => tx.rates.all());
          expect(all).toHaveLength(3);
          expect(all[2]?.id).toBe(later.id);
          expect(all.slice(0, 2).map((r) => r.id).sort()).toEqual([original.id, correction.id].sort());
          expect(all.find((r) => r.id === correction.id)).toMatchObject({ supersedesId: original.id, base: "USDC", quote: "ARS" });
          expect(all.every((r) => r.createdAt instanceof Date)).toBe(true);
        });

        it("lists the members and keeps each member's display currency", async () => {
          await write((tx) => tx.members.add("viewer", "VIEWER"));
          expect(await read((tx) => tx.members.list())).toEqual([
            { userId: OWNER.userId, role: "OWNER" },
            { userId: "viewer", role: "VIEWER" },
          ].sort((x, y) => (x.userId < y.userId ? -1 : 1)));
          expect(await read((tx) => tx.members.displayCurrency(OWNER.userId))).toBeNull();
          await harness.unitOfWork.run({ ledgerId, actor, mode: "member" }, (tx) => tx.members.setDisplayCurrency(OWNER.userId, "USDC"));
          expect(await read((tx) => tx.members.displayCurrency(OWNER.userId))).toBe("USDC");
          expect((await read((tx) => tx.members.list())).find((m) => m.userId === OWNER.userId)).toEqual({ userId: OWNER.userId, role: "OWNER", displayCurrency: "USDC" });
          await harness.unitOfWork.run({ ledgerId, actor, mode: "member" }, (tx) => tx.members.setDisplayCurrency(OWNER.userId, null));
          expect(await read((tx) => tx.members.displayCurrency(OWNER.userId))).toBeNull();
        });

        it("lets a VIEWER change their own display currency in member mode but still refuses a write", async () => {
          await write((tx) => tx.members.add("viewer", "VIEWER"));
          const viewer: Actor = { userId: "viewer" };
          await harness.unitOfWork.run({ ledgerId, actor: viewer, mode: "member" }, (tx) => tx.members.setDisplayCurrency("viewer", "ARS"));
          expect(await run("read", (tx) => tx.members.displayCurrency("viewer"), viewer)).toBe("ARS");
          await expect(run("write", (tx) => tx.ledgers.bumpSeq(), viewer)).rejects.toBeInstanceOf(ForbiddenError);
        });

        it("rejects an unknown display currency and a member mode run by a stranger", async () => {
          await expect(harness.unitOfWork.run({ ledgerId, actor, mode: "member" }, (tx) => tx.members.setDisplayCurrency(OWNER.userId, "NOPE"))).rejects.toThrow();
          expect(await read((tx) => tx.members.displayCurrency(OWNER.userId))).toBeNull();
          await expect(harness.unitOfWork.run({ ledgerId, actor: { userId: "stranger" }, mode: "member" }, (tx) => tx.members.setDisplayCurrency("stranger", "ARS"))).rejects.toBeInstanceOf(NotAMemberError);
        });
      });
    }

    if (parts.includes("journal")) {
      /** Operation + entry (cash +amount, salary -amount) with the next seq. */
      const postCash = async (tx: LedgerTx, amount: string, over: { description?: string; at?: Date; effectiveDate?: string } = {}) => {
        const cash = await accountId(tx, SEEDED.cashArs);
        const salary = await accountId(tx, SEEDED.salary);
        const at = over.at ?? D1;
        const operation = newOperation({ description: over.description ?? "lunch", effectiveAt: at, effectiveDate: over.effectiveDate ?? "2026-03-10" });
        await tx.operations.insert(operation);
        const entry = newEntry({
          operationId: operation.id,
          seq: await tx.ledgers.bumpSeq(),
          effectiveAt: at,
          postings: [
            { accountId: cash, amount },
            { accountId: salary, amount: `-${amount}` },
          ],
        });
        await tx.entries.insert(entry);
        return { operation, entry, cash, salary };
      };

      describe("read ports", () => {
        it("lists every operation with its recording time, oldest first, reversals included", async () => {
          const first = await write((tx) => postCash(tx, "10", { description: "first" }));
          const second = await write((tx) => postCash(tx, "20", { description: "second", at: D2, effectiveDate: "2026-03-12" }));
          const reversal = newOperation({ type: "REVERSAL", description: "undo", reversesOperationId: first.operation.id, effectiveAt: D2, effectiveDate: "2026-03-12" });
          await write((tx) => tx.operations.insert(reversal));
          const all = await read((tx) => tx.operations.all());
          expect(all.map((o) => o.id)).toEqual([first.operation.id, second.operation.id, reversal.id]);
          expect(all.every((o) => o.recordedAt instanceof Date)).toBe(true);
          expect(all[2]).toMatchObject({ type: "REVERSAL", reversesOperationId: first.operation.id });
          for (let i = 1; i < all.length; i++) expect(all[i]!.recordedAt.getTime()).toBeGreaterThanOrEqual(all[i - 1]!.recordedAt.getTime());
        });
      });

      describe("operations", () => {
        it("stores an operation and finds it by id and by idempotency key", async () => {
          const operation = newOperation({ externalRef: "ext-1", evidenceRef: "receipt.pdf", payload: { type: "EXPENSE", lines: [{ amount: "10.5" }], nested: { ok: true } } });
          await write((tx) => tx.operations.insert(operation));
          const byId = await read((tx) => tx.operations.get(operation.id));
          const byKey = await read((tx) => tx.operations.byIdempotencyKey(operation.idempotencyKey));
          expect(byId).toEqual(byKey);
          expect(byId).toMatchObject({ id: operation.id, type: "EXPENSE", description: operation.description, externalRef: "ext-1", evidenceRef: "receipt.pdf", ruleVersion: 1, effectiveDate: "2026-03-10", createdBy: actor.userId });
          expect(byId?.effectiveAt.toISOString()).toBe(operation.effectiveAt.toISOString());
          expect(byId?.recordedAt).toBeInstanceOf(Date);
          expect(byId?.payload).toEqual(operation.payload);
          expect(await read((tx) => tx.operations.get(randomUUID()))).toBeNull();
          expect(await read((tx) => tx.operations.byIdempotencyKey("nope"))).toBeNull();
        });

        it("rejects a second operation with the same idempotency key", async () => {
          await write((tx) => tx.operations.insert(newOperation({ idempotencyKey: "same-key" })));
          await expect(write((tx) => tx.operations.insert(newOperation({ idempotencyKey: "same-key" })))).rejects.toThrow();
        });

        it("rejects a second operation with the same external reference, even once the first is reversed", async () => {
          const first = newOperation({ externalRef: "bank-1" });
          await write((tx) => tx.operations.insert(first));
          await write((tx) => tx.operations.insert(newOperation({ type: "REVERSAL", reversesOperationId: first.id })));
          await expect(write((tx) => tx.operations.insert(newOperation({ externalRef: "bank-1" })))).rejects.toThrow();
        });

        it("finds the reversal of an operation", async () => {
          const original = newOperation();
          const reversal = newOperation({ type: "REVERSAL", reversesOperationId: original.id });
          await write(async (tx) => {
            await tx.operations.insert(original);
            await tx.operations.insert(reversal);
          });
          expect((await read((tx) => tx.operations.reversalOf(original.id)))?.id).toBe(reversal.id);
          expect(await read((tx) => tx.operations.reversalOf(reversal.id))).toBeNull();
        });

        it("finds duplicates by account, date, signed amount and description", async () => {
          const { operation, cash, salary } = await write((tx) => postCash(tx, "50", { description: "Lunch" }));
          const base = { accountId: cash, effectiveDate: "2026-03-10", amount: d("50"), description: "  lunch " };
          const found = (query: Partial<typeof base>) => read((tx) => tx.operations.findDuplicates({ ...base, ...query }));
          expect((await found({})).map((o) => o.id)).toEqual([operation.id]);
          expect(await found({ amount: d("51") })).toEqual([]);
          expect(await found({ effectiveDate: "2026-03-11" })).toEqual([]);
          expect(await found({ description: "dinner" })).toEqual([]);
          expect(await found({ accountId: salary })).toEqual([]);
          expect((await found({ accountId: salary, amount: d("-50") })).map((o) => o.id)).toEqual([operation.id]);
        });
      });

      describe("category labels", () => {
        it("labels an operation and replaces the label", async () => {
          const [a, b] = [randomUUID(), randomUUID()];
          const operation = newOperation();
          await write(async (tx) => {
            for (const [id, name] of [[a, "A"], [b, "B"]] as const) await tx.categories.create({ id, type: "EXPENSE", name, icon: "other", colour: "neutral" });
            await tx.operations.insert(operation);
            await tx.categories.label(operation.id, a);
          });
          expect(await read((tx) => tx.categories.labelOf(operation.id))).toBe(a);
          await write((tx) => tx.categories.label(operation.id, b));
          expect(await read((tx) => tx.categories.labels())).toEqual(new Map([[operation.id, b]]));
        });

        it("has no label for an unlabelled operation and refuses an unknown operation or category", async () => {
          const id = randomUUID();
          const operation = newOperation();
          await write(async (tx) => {
            await tx.categories.create({ id, type: "EXPENSE", name: "C", icon: "other", colour: "neutral" });
            await tx.operations.insert(operation);
          });
          expect(await read((tx) => tx.categories.labelOf(operation.id))).toBeNull();
          await expect(write((tx) => tx.categories.label(randomUUID(), id))).rejects.toThrow();
          await expect(write((tx) => tx.categories.label(operation.id, randomUUID()))).rejects.toThrow();
          expect(await read((tx) => tx.categories.labels())).toEqual(new Map());
        });
      });

      describe("entries", () => {
        it("reads postings back in the order they were written", async () => {
          const cash = await read((tx) => accountId(tx, SEEDED.cashArs));
          const salary = await read((tx) => accountId(tx, SEEDED.salary));
          const operation = newOperation();
          const postings = [1, 2, 3, 4, 5, 6].flatMap((k) => [
            { accountId: cash, amount: String(k) },
            { accountId: salary, amount: String(-k) },
          ]);
          await write(async (tx) => {
            await tx.operations.insert(operation);
            await tx.entries.insert(newEntry({ operationId: operation.id, seq: await tx.ledgers.bumpSeq(), postings }));
          });
          const stored = await read((tx) => tx.entries.forOperation(operation.id));
          expect(stored?.postings.map((p) => p.amount.toFixed())).toEqual(postings.map((p) => p.amount));
        });

        it("keeps amounts, currencies and rate snapshots exactly", async () => {
          const bank = await read((tx) => accountId(tx, SEEDED.bankUsdc));
          const salary = await read((tx) => accountId(tx, SEEDED.salary));
          const operation = newOperation({ type: "INCOME" });
          const entry = newEntry({
            operationId: operation.id,
            seq: 1,
            postings: [
              { accountId: bank, currency: USDC, amount: "10.500001", functionalAmount: "12601.30", rate: "1200.123456789012345678" },
              { accountId: salary, currency: ARS, amount: "-12601.30" },
            ],
          });
          await write(async (tx) => {
            await tx.operations.insert(operation);
            await tx.ledgers.bumpSeq();
            await tx.entries.insert(entry);
          });
          const stored = await read((tx) => tx.entries.forOperation(operation.id));
          expect(stored).toMatchObject({ id: entry.id, ledgerId, operationId: operation.id, seq: 1, kind: "POSTING" });
          expect(stored?.effectiveAt.toISOString()).toBe(entry.effectiveAt.toISOString());
          const [first, second] = stored?.postings ?? [];
          expect(first).toMatchObject({ id: entry.postings[0]?.id, accountId: bank });
          expect(first?.currency).toMatchObject({ code: "USDC", scale: 6 });
          expect([first?.amount.toFixed(), first?.functionalAmount.toFixed(), first?.rate.rate.toFixed()]).toEqual(["10.500001", "12601.3", "1200.123456789012345678"]);
          expect(first?.rate).toMatchObject({ source: "MANUAL", origin: "TABLE" });
          expect(first?.rate.effectiveAt.toISOString()).toBe(entry.effectiveAt.toISOString());
          expect(second?.currency.code).toBe("ARS");
          expect(second?.rate.origin).toBe("TABLE");
        });

        it("finds the entry of an operation and lists entries in seq order", async () => {
          const { entry: first } = await write((tx) => postCash(tx, "10"));
          const { entry: second, operation } = await write((tx) => postCash(tx, "20", { at: D2, effectiveDate: "2026-03-12" }));
          expect((await read((tx) => tx.entries.all())).map((e) => [e.id, e.seq])).toEqual([
            [first.id, 1],
            [second.id, 2],
          ]);
          expect((await read((tx) => tx.entries.forOperation(operation.id)))?.id).toBe(second.id);
          expect(await read((tx) => tx.entries.forOperation(randomUUID()))).toBeNull();
        });

        type Ids = { cash: string; salary: string; operationId: string };
        const rejected: Array<[string, (ids: Ids) => ReturnType<typeof newEntry>]> = [
          ["a seq that is not the ledger's lastSeq", (i) => newEntry({ operationId: i.operationId, seq: 5, postings: [{ accountId: i.cash, amount: "1" }, { accountId: i.salary, amount: "-1" }] })],
          ["an entry that does not balance", (i) => newEntry({ operationId: i.operationId, seq: 1, postings: [{ accountId: i.cash, amount: "1" }, { accountId: i.salary, amount: "-2" }] })],
          ["an entry with a single posting", (i) => newEntry({ operationId: i.operationId, seq: 1, postings: [{ accountId: i.cash, amount: "1" }] })],
          ["an entry for an unknown operation", (i) => newEntry({ operationId: randomUUID(), seq: 1, postings: [{ accountId: i.cash, amount: "1" }, { accountId: i.salary, amount: "-1" }] })],
          ["a reversal entry that reverses nothing", (i) => newEntry({ operationId: i.operationId, seq: 1, kind: "REVERSAL", postings: [{ accountId: i.cash, amount: "1" }, { accountId: i.salary, amount: "-1" }] })],
        ];
        it.each(rejected)("refuses %s and leaves nothing behind", async (_label, build) => {
          const cash = await read((tx) => accountId(tx, SEEDED.cashArs));
          const salary = await read((tx) => accountId(tx, SEEDED.salary));
          const operation = newOperation();
          await expect(
            write(async (tx) => {
              await tx.operations.insert(operation);
              await tx.ledgers.bumpSeq();
              await tx.entries.insert(build({ cash, salary, operationId: operation.id }));
            }),
          ).rejects.toThrow();
          expect(await read((tx) => tx.entries.all())).toEqual([]);
          expect(await read((tx) => tx.operations.get(operation.id))).toBeNull();
          expect((await read((tx) => tx.ledgers.get()))?.lastSeq).toBe(0);
        });
      });

      describe("lots", () => {
        /** Income of 10 USDC (lot, 12000 ARS) on D1, then an expense of 5 USDC on D2 that could consume half of it. */
        const incomeThenExpense = async (tx: LedgerTx) => {
          const bank = await accountId(tx, SEEDED.bankUsdc);
          const salary = await accountId(tx, SEEDED.salary);
          const food = await accountId(tx, SEEDED.food);
          const income = newOperation({ type: "INCOME" });
          await tx.operations.insert(income);
          const incomeEntry = newEntry({
            operationId: income.id,
            seq: await tx.ledgers.bumpSeq(),
            effectiveAt: D1,
            postings: [
              { accountId: bank, currency: USDC, amount: "10", functionalAmount: "12000", rate: "1200" },
              { accountId: salary, amount: "-12000" },
            ],
          });
          await tx.entries.insert(incomeEntry);
          const lot = newLot({ id: randomUUID(), accountId: bank, currency: "USDC", acquiredAt: D1, qty: d("10"), costFunctional: d("12000"), sourcePostingRef: "posting#0" });
          await tx.lots.insert(lot, incomeEntry.postings[0]!.id);

          const expense = newOperation({ type: "EXPENSE" });
          await tx.operations.insert(expense);
          const expenseEntry = newEntry({
            operationId: expense.id,
            seq: await tx.ledgers.bumpSeq(),
            effectiveAt: D2,
            postings: [
              { accountId: bank, currency: USDC, amount: "-5", functionalAmount: "-6000", rate: "1200" },
              { accountId: food, amount: "6000" },
            ],
          });
          await tx.entries.insert(expenseEntry);
          return { bank, lot, incomeEntry, expenseEntry };
        };

        it("stores a lot against its source posting and reads it back", async () => {
          const { lot, incomeEntry } = await write(incomeThenExpense);
          const [stored] = await read((tx) => tx.lots.all());
          expect(stored).toMatchObject({ id: lot.id, accountId: lot.accountId, currency: "USDC", sourcePostingRef: incomeEntry.postings[0]!.id, voided: false });
          expect([stored?.qtyInitial.toFixed(), stored?.qtyRemaining.toFixed(), stored?.costRemainingFunctional.toFixed(), stored?.unitCostFunctional.toFixed()]).toEqual(["10", "10", "12000", "1200"]);
          expect(stored?.acquiredAt.toISOString()).toBe(D1.toISOString());
          expect(stored?.heldSince.toISOString()).toBe(D1.toISOString());
        });

        it("apply changes only the remaining quantity, the remaining cost and the void flag", async () => {
          const { lot } = await write(incomeThenExpense);
          await write((tx) =>
            tx.lots.apply([{ ...lot, qtyRemaining: d("4"), costRemainingFunctional: d("4800"), qtyInitial: d("999"), acquiredAt: D2, heldSince: D2, unitCostFunctional: d("1") }]),
          );
          const [after] = await read((tx) => tx.lots.all());
          expect([after?.qtyRemaining.toFixed(), after?.costRemainingFunctional.toFixed()]).toEqual(["4", "4800"]);
          expect([after?.qtyInitial.toFixed(), after?.unitCostFunctional.toFixed()]).toEqual(["10", "1200"]);
          expect([after?.acquiredAt.toISOString(), after?.heldSince.toISOString()]).toEqual([D1.toISOString(), D1.toISOString()]);
          await write((tx) => tx.lots.apply([{ ...lot, qtyRemaining: d("0"), costRemainingFunctional: d("0"), voided: true }]));
          expect((await read((tx) => tx.lots.all()))[0]?.voided).toBe(true);
        });

        it("apply rejects a lot it does not know and a remaining quantity above the initial one", async () => {
          const { lot } = await write(incomeThenExpense);
          await expect(write((tx) => tx.lots.apply([{ ...lot, id: randomUUID() }]))).rejects.toThrow();
          await expect(write((tx) => tx.lots.apply([{ ...lot, qtyRemaining: d("11") }]))).rejects.toThrow();
          expect((await read((tx) => tx.lots.all()))[0]?.qtyRemaining.toFixed()).toBe("10");
        });

        it("records consumptions per entry and lists the lots an entry created", async () => {
          const { lot, incomeEntry, expenseEntry } = await write(async (tx) => {
            const made = await incomeThenExpense(tx);
            await tx.lots.addConsumption({ lotId: made.lot.id, postingId: made.expenseEntry.postings[0]!.id, qty: d("5"), costFunctional: d("6000") });
            return made;
          });
          const takes = await read((tx) => tx.lots.consumptionsFor(expenseEntry.id));
          expect(takes.map((t) => [t.lotId, t.qty.toFixed(), t.costFunctional.toFixed()])).toEqual([[lot.id, "5", "6000"]]);
          expect(await read((tx) => tx.lots.consumptionsFor(incomeEntry.id))).toEqual([]);
          expect(await read((tx) => tx.lots.createdBy(incomeEntry.id))).toEqual([lot.id]);
          expect(await read((tx) => tx.lots.createdBy(expenseEntry.id))).toEqual([]);
          const all = await read((tx) => tx.lots.allConsumptions());
          expect(all.map((c) => [c.lotId, c.postingId, c.qty.toFixed(), c.costFunctional.toFixed()])).toEqual([[lot.id, expenseEntry.postings[0]!.id, "5", "6000"]]);
        });

        it("reports the latest creating or consuming entry as the account's lot activity", async () => {
          const { bank, lot, expenseEntry } = await write(incomeThenExpense);
          expect((await read((tx) => tx.lots.lastActivity(bank, "USDC")))?.toISOString()).toBe(D1.toISOString());
          await write((tx) => tx.lots.addConsumption({ lotId: lot.id, postingId: expenseEntry.postings[0]!.id, qty: d("5"), costFunctional: d("6000") }));
          expect((await read((tx) => tx.lots.lastActivity(bank, "USDC")))?.toISOString()).toBe(D2.toISOString());
          expect(await read((tx) => tx.lots.lastActivity(bank, "BTC"))).toBeNull();
          const cash = await read((tx) => accountId(tx, SEEDED.cashArs));
          expect(await read((tx) => tx.lots.lastActivity(cash, "ARS"))).toBeNull();
        });
      });

      describe("audit", () => {
        const row = (n: number) => ({
          actorId: actor.userId,
          action: "TEST",
          entityType: "thing",
          entityId: `e${n}`,
          before: n === 1 ? undefined : { n: n - 1, nested: { list: [1, 2] } },
          after: { n, at: D1 },
        });

        it("is empty before the first row", async () => {
          expect(await read((tx) => tx.audit.head())).toBeNull();
          expect(await read((tx) => tx.audit.all())).toEqual([]);
        });

        it("chains rows with consecutive seq and verifies after a reload", async () => {
          const appended = await write(async (tx) => [await tx.audit.append(row(1)), await tx.audit.append(row(2)), await tx.audit.append(row(3))]);
          expect(appended.map((r) => r.seq)).toEqual([1, 2, 3]);
          expect(appended[0]?.prevHash).toBe(GENESIS_HASH);
          expect(appended[1]?.prevHash).toBe(appended[0]?.hash);
          const stored = await read((tx) => tx.audit.all());
          expect(stored.map((r) => r.seq)).toEqual([1, 2, 3]);
          expect(stored[0]).toMatchObject({ actorId: actor.userId, action: "TEST", entityType: "thing", entityId: "e1", before: null });
          expect(stored[1]?.before).toEqual({ n: 1, nested: { list: [1, 2] } });
          expect(stored[1]?.after).toEqual({ n: 2, at: D1.toISOString() });
          expect(stored[0]?.at).toBeInstanceOf(Date);
          expect(verifyChain(toChainRows(ledgerId, stored))).toEqual({ ok: true });
          expect((await read((tx) => tx.audit.head()))?.hash).toBe(appended[2]?.hash);
        });

        it("keeps chaining across separate runs", async () => {
          await write((tx) => tx.audit.append(row(1)));
          await write((tx) => tx.audit.append(row(2)));
          const stored = await read((tx) => tx.audit.all());
          expect(stored.map((r) => r.seq)).toEqual([1, 2]);
          expect(verifyChain(toChainRows(ledgerId, stored))).toEqual({ ok: true });
        });
      });

      describe("assertions", () => {
        it("keeps one assertion per account and instant, the last one written", async () => {
          const cash = await read((tx) => accountId(tx, SEEDED.cashArs));
          const asOf = new Date("2026-03-31T23:59:59.000Z");
          await write((tx) => tx.assertions.upsert({ id: randomUUID(), accountId: cash, asOf, nativeAmount: d("100.50"), evidenceRef: "statement-1" }));
          await write((tx) => tx.assertions.upsert({ id: randomUUID(), accountId: cash, asOf, nativeAmount: d("120") }));
          await write((tx) => tx.assertions.upsert({ id: randomUUID(), accountId: cash, asOf: new Date("2026-04-30T23:59:59.000Z"), nativeAmount: d("7") }));
          const all = await read((tx) => tx.assertions.all());
          expect(all).toHaveLength(2);
          const march = all.find((a) => a.asOf.getTime() === asOf.getTime());
          expect(march?.nativeAmount.toFixed()).toBe("120");
          expect(march?.evidenceRef).toBeUndefined();
        });
      });

      describe("atomicity", () => {
        it("leaves nothing behind when a run fails after writing every kind of record", async () => {
          let operationId = "";
          await expect(
            write(async (tx) => {
              const posted = await postCash(tx, "10");
              operationId = posted.operation.id;
              const lot = newLot({ id: randomUUID(), accountId: posted.cash, currency: "ARS", acquiredAt: D1, qty: d("10"), costFunctional: d("10"), sourcePostingRef: "posting#0" });
              await tx.lots.insert(lot, posted.entry.postings[0]!.id);
              await tx.audit.append({ actorId: actor.userId, action: "TEST", entityType: "entry", entityId: posted.entry.id });
              await tx.assertions.upsert({ id: randomUUID(), accountId: posted.cash, asOf: D1, nativeAmount: d("10") });
              throw new Error("abort");
            }),
          ).rejects.toThrow("abort");
          await read(async (tx) => {
            expect(await tx.operations.get(operationId)).toBeNull();
            expect(await tx.entries.all()).toEqual([]);
            expect(await tx.lots.all()).toEqual([]);
            expect(await tx.audit.all()).toEqual([]);
            expect(await tx.assertions.all()).toEqual([]);
            expect((await tx.ledgers.get())?.lastSeq).toBe(0);
          });
        });
      });
    }
  });
}
