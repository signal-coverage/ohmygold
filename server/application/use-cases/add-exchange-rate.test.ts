import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { ForbiddenError, IdempotencyConflictError, ValidationError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { addExchangeRate } from "@/server/application/use-cases/add-exchange-rate";
import { LedgerArchivedError } from "@/server/domain";

async function setup() {
  const base = await setupPostingWorld();
  const add = (over: Record<string, unknown> = {}, actor = OWNER) =>
    addExchangeRate(base.world.deps, {
      ledgerId: base.ledgerId,
      actor,
      base: "BTC",
      quote: "ARS",
      rate: "90000000",
      effectiveAt: new Date("2026-03-09T12:00:00.000Z"),
      source: "MANUAL",
      sourceType: "MANUAL",
      ...over,
    } as Parameters<typeof addExchangeRate>[1]);
  return { ...base, add };
}

describe("addExchangeRate", () => {
  it("stores the rate exactly and writes one RATE_ADDED audit row", async () => {
    const { add, run } = await setup();
    const before = (await run("read", (tx) => tx.audit.all())).length;
    const { rateId } = await add({ rate: "90000000.123456789" });
    const [stored] = await run("read", (tx) => tx.rates.candidates("BTC", "ARS", new Date("2026-03-10T00:00:00.000Z")));
    expect(stored).toMatchObject({ id: rateId, base: "BTC", quote: "ARS", source: "MANUAL", sourceType: "MANUAL" });
    expect(stored?.rate.toFixed()).toBe("90000000.123456789");
    const audit = await run("read", (tx) => tx.audit.all());
    expect(audit).toHaveLength(before + 1);
    expect(audit.at(-1)).toMatchObject({ action: "RATE_ADDED", entityType: "exchange_rate", entityId: rateId, actorId: OWNER.userId });
    expect(audit.at(-1)?.after).toMatchObject({ base: "BTC", quote: "ARS", rate: "90000000.123456789", source: "MANUAL" });
  });

  it("makes the rate available to the next posting", async () => {
    const { add, post, commands, ids, run } = await setup();
    await add({ base: "USDC", quote: "ARS", rate: "1300", effectiveAt: new Date("2026-03-10T00:00:00.000Z") });
    const { entryId } = await post(commands.income({ assetAccountId: ids.bank }));
    const entry = (await run("read", (tx) => tx.entries.all())).find((e) => e.id === entryId);
    expect(entry?.postings[0]?.rate.rate.toFixed()).toBe("1300");
  });

  it.each([
    ["zero", { rate: "0" }],
    ["negative", { rate: "-5" }],
    ["scientific notation", { rate: "1e3" }],
    ["text", { rate: "abc" }],
    ["the same currency on both sides", { base: "ARS", quote: "ARS" }],
    ["an unknown base currency", { base: "XXX" }],
    ["an unknown quote currency", { quote: "XXX" }],
    ["a blank source", { source: "  " }],
    ["an invalid date", { effectiveAt: new Date("nope") }],
    ["an unsupported source type", { sourceType: "MAGIC" }],
  ])("rejects %s", async (_label, over) => {
    const { add, run } = await setup();
    const before = (await run("read", (tx) => tx.audit.all())).length;
    await expect(add(over)).rejects.toBeInstanceOf(ValidationError);
    expect((await run("read", (tx) => tx.audit.all())).length).toBe(before);
  });

  describe("append-only corrections", () => {
    it("rejects a second live rate for the same pair, source and instant unless it supersedes the first", async () => {
      const { add } = await setup();
      await add();
      await expect(add({ rate: "91000000" })).rejects.toBeInstanceOf(ValidationError);
    });

    it("lets a correction supersede the rate, and the superseded one stops winning the lookup", async () => {
      const { add, post, commands, run } = await setup();
      const first = await add({ base: "USDC", quote: "ARS", rate: "1250", effectiveAt: new Date("2026-03-10T00:00:00.000Z") });
      const second = await add({ base: "USDC", quote: "ARS", rate: "1260", effectiveAt: new Date("2026-03-10T00:00:00.000Z"), supersedesId: first.rateId });
      expect(second.rateId).not.toBe(first.rateId);
      const { entryId } = await post(commands.income());
      const entry = (await run("read", (tx) => tx.entries.all())).find((e) => e.id === entryId);
      expect(entry?.postings[0]?.rate).toMatchObject({ rateId: second.rateId });
      expect(entry?.postings[0]?.rate.rate.toFixed()).toBe("1260");
      expect((await run("read", (tx) => tx.rates.candidates("USDC", "ARS", new Date("2026-03-11T00:00:00.000Z")))).length).toBe(3);
    });

    it("rejects superseding an unknown rate, a rate of another pair and a rate that was already superseded", async () => {
      const { add } = await setup();
      const first = await add();
      const other = await add({ base: "ETH", quote: "ARS", rate: "4000000" });
      await expect(add({ supersedesId: "00000000-0000-4000-8000-000000000000", effectiveAt: new Date("2026-03-09T13:00:00.000Z") })).rejects.toBeInstanceOf(ValidationError);
      await expect(add({ supersedesId: other.rateId })).rejects.toBeInstanceOf(ValidationError);
      await add({ rate: "91000000", supersedesId: first.rateId });
      await expect(add({ rate: "92000000", supersedesId: first.rateId })).rejects.toBeInstanceOf(ValidationError);
    });

    it("accepts a new rate at a different instant without superseding anything", async () => {
      const { add } = await setup();
      await add();
      await expect(add({ rate: "95000000", effectiveAt: new Date("2026-03-10T12:00:00.000Z") })).resolves.toHaveProperty("rateId");
    });
  });

  it("forbids a VIEWER and refuses an archived ledger", async () => {
    const { add, run } = await setup();
    await run("write", (tx) => tx.members.add("viewer", "VIEWER"));
    await expect(add({}, { userId: "viewer" })).rejects.toBeInstanceOf(ForbiddenError);
    await run("write", (tx) => tx.ledgers.update({ status: "ARCHIVED" }));
    await expect(add()).rejects.toBeInstanceOf(LedgerArchivedError);
  });

  describe("client-chosen ids (R15)", () => {
    it("stores the rate under the given id and replays it without writing", async () => {
      const { add, run } = await setup();
      const rateId = randomUUID();
      expect(await add({ rateId })).toEqual({ rateId, replayed: false });
      const audit = (await run("read", (tx) => tx.audit.all())).length;
      const rates = (await run("read", (tx) => tx.rates.all())).length;
      expect(await add({ rateId })).toEqual({ rateId, replayed: true });
      expect((await run("read", (tx) => tx.audit.all())).length).toBe(audit);
      expect((await run("read", (tx) => tx.rates.all())).length).toBe(rates);
    });

    it("conflicts when the id is reused for a different rate", async () => {
      const { add } = await setup();
      const rateId = randomUUID();
      await add({ rateId });
      await expect(add({ rateId, rate: "1" })).rejects.toBeInstanceOf(IdempotencyConflictError);
      await expect(add({ rateId, source: "OTHER" })).rejects.toBeInstanceOf(IdempotencyConflictError);
    });

    it("conflicts when the id belongs to another ledger", async () => {
      const { add, world } = await setup();
      const other = await world.seed({ userId: "u2" });
      const rateId = randomUUID();
      await addExchangeRate(world.deps, { ledgerId: other.ledgerId, actor: other.actor, rateId, base: "BTC", quote: "ARS", rate: "1", effectiveAt: new Date("2026-03-09T12:00:00.000Z"), source: "MANUAL", sourceType: "MANUAL" });
      await expect(add({ rateId })).rejects.toBeInstanceOf(IdempotencyConflictError);
    });

    it("rejects an id that is not a UUID", async () => {
      const { add } = await setup();
      await expect(add({ rateId: "nope" })).rejects.toBeInstanceOf(ValidationError);
    });
  });
});
