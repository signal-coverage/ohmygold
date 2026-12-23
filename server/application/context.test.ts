import { describe, expect, it } from "vitest";
import { parsePostCommand } from "@/server/application/commands";
import {
  assertLotChronology,
  currencyCodesOf,
  duplicateWarnings,
  ensureFxClearing,
  fxClearingCodes,
  loadPostingContext,
  touchedLotKeys,
} from "@/server/application/context";
import { OutOfOrderLotActivityError } from "@/server/application/errors";
import type { Ids, LedgerTx, NewRate } from "@/server/application/ports";
import { SYSTEM_KEYS } from "@/server/application/system-keys";
import { OWNER, SEEDED, newOperation, seedLedgerVia } from "@/server/application/testing/fixtures";
import { createMemoryStore } from "@/server/application/testing/memory-store";
import { RateNotFoundError, StaleRateError, d, type PlannedEntry } from "@/server/domain";
import { makeContext, makeLot } from "@/server/domain/testing/fixtures";

const NOW = new Date("2026-03-10T12:00:00.000Z");
const DAY = 86_400_000;

function makeIds(): Ids {
  let n = 0;
  return { newId: () => `id-${++n}` };
}

async function withLedger<T>(body: (tx: LedgerTx, ledgerId: string) => Promise<T>): Promise<T> {
  const { unitOfWork } = createMemoryStore();
  const { ledgerId } = await seedLedgerVia(unitOfWork);
  return unitOfWork.run({ ledgerId, actor: OWNER, mode: "write" }, (tx) => body(tx, ledgerId));
}

const rate = (over: Omit<Partial<NewRate>, "rate" | "effectiveAt"> & { rate: string; at: Date }): NewRate => ({
  id: over.id ?? `rate-${Math.random()}`,
  base: over.base ?? "USDC",
  quote: over.quote ?? "ARS",
  rate: d(over.rate),
  effectiveAt: over.at,
  source: over.source ?? "MANUAL",
  sourceType: "MANUAL",
  ...(over.supersedesId && { supersedesId: over.supersedesId }),
});

const load = async (tx: LedgerTx, codes: readonly string[] = ["USDC"], effectiveAt = NOW) => {
  const ledger = await tx.ledgers.get();
  if (!ledger) throw new Error("no ledger");
  return loadPostingContext(tx, { ledger, effectiveAt, currencyCodes: codes, ids: makeIds() });
};

describe("loadPostingContext", () => {
  it("assembles the ledger's currencies, accounts, system accounts and lots", async () => {
    await withLedger(async (tx) => {
      const keys = await tx.accounts.systemKeys();
      await ensureFxClearing(tx, ["USDC", "ARS"], makeIds());
      const { ctx, accounts } = await load(tx);
      expect(ctx.functional.code).toBe("ARS");
      expect(ctx.currencies.get("USDC")?.scale).toBe(6);
      expect(ctx.effectiveAt).toEqual(NOW);
      expect(ctx.system.rounding).toBe(keys.get(SYSTEM_KEYS.rounding));
      expect(ctx.system.fees).toBe(keys.get(SYSTEM_KEYS.fees));
      expect(ctx.lots).toEqual([]);
      expect(ctx.accounts).toBe(accounts);
      expect([...accounts.values()].some((a) => a.name === SEEDED.cashArs)).toBe(true);
      expect(ctx.newId()).toBe("id-1");
    });
  });

  it("looks a rate up in the ledger's table, from its default source, at the effective instant", async () => {
    await withLedger(async (tx) => {
      await tx.rates.add(rate({ rate: "1100", at: new Date(NOW.getTime() - 2 * DAY) }));
      await tx.rates.add(rate({ id: "newer", rate: "1200", at: new Date(NOW.getTime() - DAY) }));
      const { ctx } = await load(tx);
      const snapshot = ctx.resolveRate({ base: "USDC", quote: "ARS" });
      expect(snapshot).toMatchObject({ origin: "TABLE", rateId: "newer", source: "MANUAL" });
      expect(snapshot.rate.toFixed()).toBe("1200");
    });
  });

  it("derives the inverse of a stored rate and uses identity for one currency", async () => {
    await withLedger(async (tx) => {
      await tx.rates.add(rate({ base: "ARS", quote: "USDC", rate: "0.001", at: new Date(NOW.getTime() - DAY) }));
      const { ctx } = await load(tx);
      const inverse = ctx.resolveRate({ base: "USDC", quote: "ARS" });
      expect(inverse.origin).toBe("DERIVED");
      expect(inverse.rate.toFixed()).toBe("1000");
      expect(ctx.resolveRate({ base: "ARS", quote: "ARS" }).rate.toFixed()).toBe("1");
    });
  });

  it("throws RateNotFoundError when no rate exists, and only when the rate is asked for", async () => {
    await withLedger(async (tx) => {
      const { ctx } = await load(tx);
      expect(() => ctx.resolveRate({ base: "USDC", quote: "ARS" })).toThrow(RateNotFoundError);
    });
  });

  it("throws StaleRateError past the ledger's maximum age", async () => {
    await withLedger(async (tx) => {
      await tx.rates.add(rate({ rate: "1000", at: new Date(NOW.getTime() - 10 * DAY) }));
      const { ctx } = await load(tx);
      expect(() => ctx.resolveRate({ base: "USDC", quote: "ARS" })).toThrow(StaleRateError);
      await tx.ledgers.update({ rateMaxAgeDays: 30 });
      const relaxed = await load(tx);
      expect(relaxed.ctx.resolveRate({ base: "USDC", quote: "ARS" }).rate.toFixed()).toBe("1000");
    });
  });

  it("ignores a rate that is not effective yet", async () => {
    await withLedger(async (tx) => {
      await tx.rates.add(rate({ rate: "1000", at: new Date(NOW.getTime() - DAY) }));
      await tx.rates.add(rate({ rate: "9999", at: new Date(NOW.getTime() + DAY) }));
      const { ctx } = await load(tx);
      expect(ctx.resolveRate({ base: "USDC", quote: "ARS" }).rate.toFixed()).toBe("1000");
    });
  });

  it("ignores rates from another source and lets a correction replace the rate it supersedes", async () => {
    await withLedger(async (tx) => {
      await tx.rates.add(rate({ id: "wrong", rate: "1000", at: new Date(NOW.getTime() - DAY) }));
      await tx.rates.add(rate({ id: "fixed", rate: "1010", at: new Date(NOW.getTime() - DAY), supersedesId: "wrong" }));
      await tx.rates.add(rate({ rate: "5", at: new Date(NOW.getTime() - 1000), source: "OTHER" }));
      const { ctx } = await load(tx);
      expect(ctx.resolveRate({ base: "USDC", quote: "ARS" })).toMatchObject({ rateId: "fixed" });
    });
  });

  it("loads existing lots", async () => {
    await withLedger(async (tx) => {
      // a lot needs a source posting, so go through a real entry
      const bank = [...(await tx.accounts.all())].find((a) => a.name === SEEDED.bankUsdc)!;
      const salary = [...(await tx.accounts.all())].find((a) => a.name === SEEDED.salary)!;
      const operation = newOperation();
      await tx.operations.insert(operation);
      const seq = await tx.ledgers.bumpSeq();
      const entry = {
        id: "e1",
        operationId: operation.id,
        seq,
        effectiveAt: NOW,
        kind: "POSTING" as const,
        postings: [
          { id: "p1", accountId: bank.id, currency: { code: "USDC", kind: "CRYPTO" as const, scale: 6 }, amount: d("1"), functionalAmount: d("1000"), rate: { rate: d("1000"), source: "MANUAL", effectiveAt: NOW, origin: "TABLE" as const } },
          { id: "p2", accountId: salary.id, currency: { code: "ARS", kind: "FIAT" as const, scale: 2 }, amount: d("-1000"), functionalAmount: d("-1000"), rate: { rate: d("1"), source: "IDENTITY", effectiveAt: NOW, origin: "TABLE" as const } },
        ],
      };
      await tx.entries.insert(entry);
      const lot = makeLot({ id: "lot-1", accountId: "bank-usdc", qty: "1", cost: "1000", when: "2026-03-10T12:00:00Z" });
      await tx.lots.insert({ ...lot, accountId: bank.id }, "p1");
      expect((await load(tx)).ctx.lots.map((l) => l.id)).toEqual(["lot-1"]);
    });
  });
});

describe("ensureFxClearing", () => {
  it("creates one system account per currency, once", async () => {
    await withLedger(async (tx) => {
      const ids = makeIds();
      await ensureFxClearing(tx, ["USDC", "ARS", "USDC"], ids);
      const first = (await tx.accounts.all()).filter((a) => a.name.startsWith("Cambio de moneda"));
      expect(first.map((a) => a.name).sort()).toEqual(["Cambio de moneda ARS", "Cambio de moneda USDC"]);
      expect(first.every((a) => a.isSystem && a.kind === "ASSET" && a.openedAt === "1900-01-01")).toBe(true);
      expect(first.find((a) => a.name === "Cambio de moneda USDC")?.currency).toBe("USDC");

      await ensureFxClearing(tx, ["USDC", "ARS"], ids);
      expect((await tx.accounts.all()).filter((a) => a.name.startsWith("Cambio de moneda"))).toHaveLength(2);
      const keys = await tx.accounts.systemKeys();
      const { ctx } = await load(tx);
      expect(ctx.system.fxClearing("USDC")).toBe(keys.get("FX_CLEARING:USDC"));
    });
  });

  it("does nothing for an empty list", async () => {
    await withLedger(async (tx) => {
      const before = (await tx.accounts.all()).length;
      await ensureFxClearing(tx, [], makeIds());
      expect((await tx.accounts.all()).length).toBe(before);
    });
  });
});

describe("what a command needs", () => {
  const META = { idempotencyKey: "k", effectiveAt: "2026-03-10T12:00:00Z", description: "x" };
  const money = (currency: string) => ({ currency, amount: "1" });

  it("lists the distinct currencies a command mentions", () => {
    const conversion = parsePostCommand({ ...META, type: "CONVERSION", fromAccountId: "a", toAccountId: "b", from: money("USDC"), to: money("USD"), executedFunctional: money("ARS") });
    expect(currencyCodesOf(conversion).sort()).toEqual(["ARS", "USD", "USDC"]);
    const transfer = parsePostCommand({ ...META, type: "TRANSFER", fromAccountId: "a", toAccountId: "b", amount: money("USDC"), fee: { amount: money("USDC"), expenseAccountId: "f" } });
    expect(currencyCodesOf(transfer)).toEqual(["USDC"]);
    const income = parsePostCommand({ ...META, type: "INCOME", assetAccountId: "a", incomeLines: [{ accountId: "i", amount: money("USDC") }], deductionLines: [{ accountId: "t", amount: money("ARS") }] });
    expect(currencyCodesOf(income).sort()).toEqual(["ARS", "USDC"]);
    const opening = parsePostCommand({ ...META, type: "OPENING_BALANCE", accountId: "a", amount: money("BTC"), cost: { kind: "EXPLICIT", functional: money("ARS") } });
    expect(currencyCodesOf(opening).sort()).toEqual(["ARS", "BTC"]);
  });

  it("needs FX clearing accounts only for a conversion, in both currencies and the functional one", () => {
    const conversion = parsePostCommand({ ...META, type: "CONVERSION", fromAccountId: "a", toAccountId: "b", from: money("USDC"), to: money("USD") });
    expect(fxClearingCodes(conversion, "ARS").sort()).toEqual(["ARS", "USD", "USDC"]);
    const expense = parsePostCommand({ ...META, type: "EXPENSE", assetAccountId: "a", lines: [{ accountId: "f", amount: money("USDC") }] });
    expect(fxClearingCodes(expense, "ARS")).toEqual([]);
  });
});

describe("assertLotChronology", () => {
  const lot = makeLot({ id: "l1", accountId: "bank-usdc", qty: "500", cost: "600000", when: "2026-03-01T00:00:00Z" });
  const { ctx } = makeContext({ lots: [lot], effectiveAt: NOW });
  const created = makeLot({ id: "l2", accountId: "wallet-usdc-2", qty: "10", cost: "12000", when: "2026-03-10T12:00:00Z" });
  const entry = (over: Partial<PlannedEntry>): PlannedEntry => ({ postings: [], lotsCreated: [], consumptions: [], lotsAfter: [], ...over });
  const activity = (key: string, when: string) => new Map([[key, new Date(when)]]);

  it("rejects creating a lot before the account and currency's latest lot activity", () => {
    const planned = entry({ lotsCreated: [created] });
    expect(() => assertLotChronology(planned, ctx, activity("wallet-usdc-2|USDC", "2026-03-12T00:00:00Z"))).toThrow(OutOfOrderLotActivityError);
  });

  it("rejects consuming a lot before the latest activity of its account", () => {
    const planned = entry({ consumptions: [{ lotId: "l1", qty: d("1"), costFunctional: d("1200"), postingRef: "posting#0" }] });
    expect(() => assertLotChronology(planned, ctx, activity("bank-usdc|USDC", "2026-03-11T00:00:00Z"))).toThrow(OutOfOrderLotActivityError);
  });

  it("passes when the activity is equal or earlier", () => {
    const planned = entry({ lotsCreated: [created] });
    expect(() => assertLotChronology(planned, ctx, activity("wallet-usdc-2|USDC", NOW.toISOString()))).not.toThrow();
    expect(() => assertLotChronology(planned, ctx, activity("wallet-usdc-2|USDC", "2026-03-01T00:00:00Z"))).not.toThrow();
    expect(() => assertLotChronology(planned, ctx, new Map())).not.toThrow();
  });

  it("ignores accounts the entry does not touch", () => {
    const planned = entry({ lotsCreated: [created] });
    expect(() => assertLotChronology(planned, ctx, activity("bank-usdc|USDC", "2026-04-01T00:00:00Z"))).not.toThrow();
  });

  it("names the account, currency and the activity it would precede", () => {
    const planned = entry({ lotsCreated: [created] });
    try {
      assertLotChronology(planned, ctx, activity("wallet-usdc-2|USDC", "2026-03-12T00:00:00Z"));
      throw new Error("expected a rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(OutOfOrderLotActivityError);
      expect((error as Error).message).toContain("wallet-usdc-2");
      expect((error as Error).message).toContain("USDC");
    }
  });

  it("lists each touched account and currency once", () => {
    const planned = entry({
      lotsCreated: [created],
      consumptions: [
        { lotId: "l1", qty: d("1"), costFunctional: d("1200"), postingRef: "posting#0" },
        { lotId: "l1", qty: d("2"), costFunctional: d("2400"), postingRef: "posting#0" },
      ],
    });
    expect(touchedLotKeys(planned, ctx)).toEqual([
      { accountId: "bank-usdc", currency: "USDC" },
      { accountId: "wallet-usdc-2", currency: "USDC" },
    ]);
  });
});

describe("duplicateWarnings", () => {
  it("maps each match to a warning that names the earlier operation", () => {
    const earlier = { ...newOperation({ description: "lunch" }), recordedAt: NOW, createdBy: "u1" };
    expect(duplicateWarnings([])).toEqual([]);
    expect(duplicateWarnings([earlier])).toEqual([{ operationId: earlier.id, reason: "SAME_ACCOUNT_DATE_AMOUNT_AND_DESCRIPTION" }]);
  });
});
