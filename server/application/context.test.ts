import { describe, expect, it } from "vitest";
import { parsePostCommand } from "@/server/application/commands";
import { currencyCodesOf, duplicateWarnings, ensureFxClearing, fxClearingCodes, loadPostingContext } from "@/server/application/context";
import type { Ids, LedgerTx } from "@/server/application/ports";
import { SYSTEM_KEYS } from "@/server/application/system-keys";
import { OWNER, SEEDED, newOperation, seedLedgerVia } from "@/server/application/testing/fixtures";
import { createMemoryStore } from "@/server/application/testing/memory-store";

const NOW = new Date("2026-03-10T12:00:00.000Z");

function makeIds(): Ids {
  let n = 0;
  return { newId: () => `id-${++n}` };
}

async function withLedger<T>(body: (tx: LedgerTx, ledgerId: string) => Promise<T>): Promise<T> {
  const { unitOfWork } = createMemoryStore();
  const { ledgerId } = await seedLedgerVia(unitOfWork);
  return unitOfWork.run({ ledgerId, actor: OWNER, mode: "write" }, (tx) => body(tx, ledgerId));
}

describe("loadPostingContext", () => {
  it("assembles the ledger's currencies, accounts and system accounts", async () => {
    await withLedger(async (tx) => {
      const keys = await tx.accounts.systemKeys();
      const ctx = await loadPostingContext(tx, NOW);
      expect(ctx.currencies.get("USDC")?.scale).toBe(6);
      expect(ctx.effectiveAt).toEqual(NOW);
      expect(ctx.system.openingBalances).toBe(keys.get(SYSTEM_KEYS.openingBalances));
      expect(ctx.system.unreconciledDifference).toBe(keys.get(SYSTEM_KEYS.unreconciledDifference));
      expect([...ctx.accounts.values()].some((a) => a.name === SEEDED.cashArs)).toBe(true);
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
      const ctx = await loadPostingContext(tx, NOW);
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
    const transfer = parsePostCommand({ ...META, type: "TRANSFER", fromAccountId: "a", toAccountId: "b", amount: money("USDC") });
    expect(currencyCodesOf(transfer)).toEqual(["USDC"]);
    const income = parsePostCommand({ ...META, type: "INCOME", assetAccountId: "a", incomeLines: [{ accountId: "i", amount: money("USDC") }] });
    expect(currencyCodesOf(income)).toEqual(["USDC"]);
    const opening = parsePostCommand({ ...META, type: "OPENING_BALANCE", accountId: "a", amount: money("BTC"), cost: { kind: "EXPLICIT", functional: money("ARS") } });
    expect(currencyCodesOf(opening).sort()).toEqual(["ARS", "BTC"]);
  });

  it("needs FX clearing accounts only for a conversion, in its two currencies", () => {
    const conversion = parsePostCommand({ ...META, type: "CONVERSION", fromAccountId: "a", toAccountId: "b", from: money("USDC"), to: money("USD") });
    expect(fxClearingCodes(conversion).sort()).toEqual(["USD", "USDC"]);
    const expense = parsePostCommand({ ...META, type: "EXPENSE", assetAccountId: "a", lines: [{ accountId: "f", amount: money("USDC") }] });
    expect(fxClearingCodes(expense)).toEqual([]);
  });
});

describe("duplicateWarnings", () => {
  it("maps each match to a warning that names the earlier operation", () => {
    const earlier = { ...newOperation({ description: "lunch" }), recordedAt: NOW, createdBy: "u1" };
    expect(duplicateWarnings([])).toEqual([]);
    expect(duplicateWarnings([earlier])).toEqual([{ operationId: earlier.id, reason: "SAME_ACCOUNT_DATE_AMOUNT_AND_DESCRIPTION" }]);
  });
});
